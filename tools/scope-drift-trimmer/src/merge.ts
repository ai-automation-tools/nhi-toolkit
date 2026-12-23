// Several inventories in, one out, combined by identity id. Records are the same identity only
// when their ids are equal; linking different ids across sources is the hub's job (suite ADR-002).
// The result still has to go through analyze(), so findings always match the combined grants.
import { dataTimeOf, inventoryAdapter, InventoryError, notesOf, parseInventory, readJson, type SdtExtensions } from "./inventory.ts";
import { formatSchemaError, validateInventory } from "@nhi-toolkit/core";
import type { Credential, Finding, Grant, Identity, InputFile, Inventory, Timestamp } from "@nhi-toolkit/core";
import { VERSION } from "./version.ts";

const KEY = "scope-drift-trimmer";

/** `items` grouped by key, in first-seen order. */
function groupBy<T>(items: T[], key: (t: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return [...groups.values()];
}

/** The first record's fields, with the ones it leaves out taken from the next that has them. */
const fill = <T extends object>(records: T[]): T => Object.assign({}, ...records.toReversed()) as T;

/** The latest time any record gives; null when they only say "none", undefined when none says. */
function latest(times: (Timestamp | undefined)[]): Timestamp | undefined {
  const known = times.filter((t): t is string => typeof t === "string");
  if (known.length) return known.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a));
  return times.includes(null) ? null : undefined;
}

const setTime = <T extends object>(record: T, field: keyof T, times: (Timestamp | undefined)[]): T => {
  const time = latest(times);
  return time === undefined ? record : { ...record, [field]: time };
};

/** Every distinct value of a list field, or undefined when no record has the field. */
function union<T>(lists: (T[] | undefined)[]): T[] | undefined {
  const present = lists.filter((l): l is T[] => l !== undefined);
  return present.length ? groupBy(present.flat(), (v) => JSON.stringify(v)).map(([v]) => v) : undefined;
}

/**
 * One grant several documents list, newest document first. Its use is on record only when every
 * document that says so agrees: a newer `usageKnown: false` (an Entra app that has signed in
 * since) must never sit beside an older "never used". Window and verdict come from one document.
 */
function mergeGrant(grants: Grant[]): Grant {
  const stated = grants.filter((g) => g.usageKnown !== undefined);
  const usage = stated.find((g) => !g.usageKnown) ?? stated[0];
  const out = setTime(fill(grants), "lastUsedAt", grants.map((g) => g.lastUsedAt));
  if (!usage) return out;
  out.usageKnown = usage.usageKnown;
  if (usage.observationDays === undefined) delete out.observationDays;
  else out.observationDays = usage.observationDays;
  return out;
}

const mergeCredential = (creds: Credential[]): Credential =>
  (["lastUsedAt", "lastVerifiedDeadAt", "revokedAt"] as const).reduce((c, f) => setTime(c, f, creds.map((x) => x[f])), fill(creds));

function mergeIdentity(records: Identity[]): Identity {
  if (records.length === 1) return records[0];
  const out = setTime(fill(records), "lastUsedAt", records.map((r) => r.lastUsedAt));
  // "other" and "unknown" are what a tool writes when it can't tell, so a tool that can wins.
  out.kind = records.find((r) => r.kind !== "other")?.kind ?? out.kind;
  out.status = records.find((r) => r.status !== "unknown")?.status ?? out.status;
  const lists = {
    // Two grants or credentials that only share an id are different ones: both stay.
    grants: union(records.map((r) => r.grants)) && groupBy(records.flatMap((r) => r.grants ?? []), (g) => JSON.stringify([g.id, g.resource, g.permission])).map(mergeGrant),
    credentials: union(records.map((r) => r.credentials)) && groupBy(records.flatMap((r) => r.credentials ?? []), (c) => JSON.stringify([c.id, c.type])).map(mergeCredential),
    tools: union(records.map((r) => r.tools)),
    tags: union(records.map((r) => r.tags)),
    correlationKeys: union(records.map((r) => r.correlationKeys)),
    links: union(records.map((r) => r.links)),
    provenance: union(records.map((r) => r.provenance)),
  };
  return Object.assign(out, Object.fromEntries(Object.entries(lists).filter(([, v]) => v !== undefined)));
}

/** The newest copy of a finding, keeping a reviewer's verdict from any copy. */
function mergeFinding(findings: Finding[]): Finding {
  const verdict = findings.find((f) => f.status === "accepted-risk" || f.status === "false-positive");
  return verdict ? { ...findings[0], status: verdict.status } : findings[0];
}

export interface Merged {
  /** The combined inventory, for analyze(). */
  file: InputFile;
  /** What was combined, and anything one document's copy replaced. */
  note: string;
}

/**
 * Combines inventories by identity id. Where two disagree, the one whose data is newest wins
 * (the first named, on a tie). Windows end at the earliest data time among the documents that
 * record grant use, so no grant is judged past the day its own data was taken.
 * ponytail: one current document per tool. An older document's finding stays even when the same
 * tool's newer one dropped it; track findings per producer run if people merge history.
 */
export function mergeInventories(files: InputFile[]): Merged {
  if (files.length < 2) throw new InventoryError("merge needs two or more inventory files");
  const docs = files
    .map((file) => {
      if (!inventoryAdapter.accepts(readJson(file))) {
        throw new InventoryError(`${file.name}: not an inventory; run sdt analyze <export files> --out <file> on exports first, then merge that file`);
      }
      const doc = parseInventory(file);
      return { name: file.name, doc, time: dataTimeOf(doc, file.name), notes: notesOf(doc) };
    })
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time));

  const records = groupBy(docs.flatMap((d) => d.doc.identities.map((identity) => ({ identity, from: d }))), (r) => r.identity.id);
  const judged = docs.filter((d) => d.doc.identities.some((i) => i.grants?.some((g) => g.usageKnown)));
  const own = (map: Record<string, unknown> | undefined, id: string) => (map && Object.hasOwn(map, id) ? map[id] : undefined);
  // An identity's notes describe the grants of the document they came in, so only its newest counts.
  const noted = (field: "awsRecommendations" | "oktaReadOnly") =>
    Object.fromEntries(records.map((r) => [r[0].identity.id, own(r[0].from.notes[field], r[0].identity.id)]).filter(([, v]) => v !== undefined));
  const ext: SdtExtensions = {
    dataTime: (judged.length ? judged : docs).at(-1)!.time,
    sources: Object.fromEntries(
      records.map((r) => [
        r[0].identity.id,
        [...new Set(r.flatMap(({ identity, from }) => {
          const s = own(from.notes.sources, identity.id);
          return Array.isArray(s) && s.length ? (s as string[]) : [from.name];
        }))],
      ]),
    ),
    awsRecommendations: noted("awsRecommendations"),
    oktaReadOnly: noted("oktaReadOnly"),
  };

  const x = groupBy(docs.flatMap((d) => Object.entries(d.doc.x ?? {})), ([k]) => k).filter(([[k]]) => k !== KEY);
  const replaced = x.filter((copies) => union([copies.map(([, v]) => v)])!.length > 1).map(([[k]]) => k);
  const findings = groupBy(docs.flatMap((d) => d.doc.findings ?? []), (f) => f.id).map(mergeFinding);
  const syncs = union(docs.map((d) => d.doc.syncs));
  const doc: Inventory = {
    schemaVersion: docs.some((d) => d.doc.schemaVersion === "0.2") ? "0.2" : "0.1",
    generatedAt: docs[0].time,
    producer: { name: KEY, version: VERSION },
    identities: records.map((r) => mergeIdentity(r.map((x) => x.identity))),
    findings,
    ...(syncs && { syncs }),
    x: { ...Object.fromEntries(x.map(([newest]) => newest)), [KEY]: ext },
  };
  const err = validateInventory(doc);
  if (err) throw new InventoryError(`merged inventory failed schema validation: ${formatSchemaError(err)}`);

  const shared = records.filter((r) => new Set(r.map((x) => x.from)).size > 1).length;
  return {
    file: { name: files.map((f) => f.name).join(", "), content: JSON.stringify(doc) },
    note: [
      `Merged ${files.length} inventories: ${records.length} identities, ${shared} in more than one.`,
      ...(replaced.length ? [`Kept only the newest copy of x data that differs: ${replaced.join(", ")}.`] : []),
    ].join("\n"),
  };
}
