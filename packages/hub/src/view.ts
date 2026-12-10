// The current view: the newest snapshot of every instance, as one inventory. Records are linked
// across sources, never merged (ADR-002): a concatenation, plus links between records that share
// an exact correlation key, with each linked group's owner taken by precedence (config.json's
// `ownership`, default IGA, PAM, directory). Owner conflicts ride along in x.nhi-hub.ownerConflicts.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  checkPrecedence, DEFAULT_OWNER_PRECEDENCE, formatSchemaError, InventoryError, linkIdentities, readJson, resolveOwners, validateInventory,
  type Identity, type Inventory, type OwnerSource, type SourceNotes,
} from "@nhi-toolkit/core";
import { instances, readSnapshot } from "./store.ts";
import { PRODUCER, REPO, VERSION } from "./version.ts";

export function currentView(home: string, now: Date, only?: readonly string[]): Inventory {
  const docs = instances(home).filter((i) => !only || only.includes(i)).map((i) => readSnapshot(home, i));
  // Notes from two instances that share an identity id keep the last one.
  const notes: SourceNotes = {};
  for (const d of docs) {
    for (const [k, v] of Object.entries(((d.x?.[PRODUCER] ?? {}) as { notes?: SourceNotes }).notes ?? {})) {
      Object.assign((notes as Record<string, object>)[k] ??= {}, v);
    }
  }
  const owners = resolveOwners(linkIdentities(docs.flatMap((d) => d.identities)), ownerPrecedence(home));
  const doc: Inventory = {
    schemaVersion: "0.2",
    generatedAt: now.toISOString(),
    producer: { name: PRODUCER, version: VERSION, url: REPO },
    identities: owners.identities,
    syncs: docs.flatMap((d) => d.syncs ?? []),
    ...(Object.keys(notes).length || owners.conflicts.length
      ? { x: { [PRODUCER]: { ...(Object.keys(notes).length && { notes }), ...(owners.conflicts.length && { ownerConflicts: owners.conflicts }) } } }
      : {}),
  };
  const err = validateInventory(doc);
  if (err) throw new InventoryError(`merged view failed schema validation: ${formatSchemaError(err)}`);
  return doc;
}

/** `ownership` in $NHI_HOME/config.json, if set: which source's owner wins. */
export function ownerPrecedence(home: string): readonly OwnerSource[] {
  const path = join(home, "config.json");
  if (!existsSync(path)) return DEFAULT_OWNER_PRECEDENCE;
  const doc = readJson({ name: "config.json", content: readFileSync(path, "utf8") }) as { ownership?: unknown } | null;
  if (doc?.ownership === undefined) return DEFAULT_OWNER_PRECEDENCE;
  try {
    return checkPrecedence(doc.ownership);
  } catch (e) {
    throw new InventoryError(`config.json: ${(e as Error).message}`);
  }
}

export type OwnerState = "none" | "unknown" | "known";
/** `owner: null` says there is none; an absent owner says nobody recorded one. */
export const ownerState = (i: Identity): OwnerState => (i.owner === null ? "none" : i.owner === undefined ? "unknown" : "known");

export interface Filter {
  kind?: string;
  platform?: string;
  status?: string;
  owner?: OwnerState;
  orphans?: boolean;
  text?: string;
}

export function filterIdentities(ids: Identity[], f: Filter): Identity[] {
  const text = f.text?.toLowerCase();
  return ids.filter((i) =>
    (!f.kind || i.kind === f.kind) &&
    (!f.platform || i.platform === f.platform) &&
    (!f.status || i.status === f.status) &&
    (!f.owner || ownerState(i) === f.owner) &&
    (!f.orphans || ownerState(i) !== "known") &&
    (!text || `${i.id} ${i.displayName}`.toLowerCase().includes(text)),
  );
}
