// What changed between two snapshots of one instance. Use times (`lastUsedAt`) move on every
// sync, so they're counted apart from real changes; `source.syncedAt` is ignored. A partial sync
// (`complete: false`) never reports a removal: a missing record may just not have been read.
import type { Credential, Grant, Identity, Inventory } from "@nhi-toolkit/core";

export interface Changed {
  id: string;
  fields: string[];
}

export interface Section {
  added: string[];
  removed: string[];
  changed: Changed[];
}

export interface Diff {
  identities: Section;
  /** Grants and credentials are keyed `<identity id>#<grant or credential id>`, on identities in both snapshots. */
  grants: Section;
  credentials: Section;
  /** `<key> <field>` for each use time that moved. */
  volatile: string[];
  /** True when the newer snapshot was a partial sync, so removals were not reported. */
  partial: boolean;
}

const VOLATILE = new Set(["lastUsedAt"]);
const NESTED = new Set(["grants", "credentials", "source"]);

/** JSON with sorted keys, so two equal records compare equal whatever their key order. */
const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)))
      : x);

function compare<T extends object>(
  before: Map<string, T>, after: Map<string, T>, partial: boolean, skip: Set<string>, volatile: string[],
): Section {
  const section: Section = { added: [], removed: [], changed: [] };
  if (!partial) section.removed.push(...[...before.keys()].filter((key) => !after.has(key)));
  for (const [key, a] of after) {
    const b = before.get(key);
    if (!b) {
      section.added.push(key);
      continue;
    }
    const fields = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((f) => !skip.has(f)).sort();
    const changed: string[] = [];
    for (const f of fields) {
      if (stable((b as Record<string, unknown>)[f]) === stable((a as Record<string, unknown>)[f])) continue;
      if (VOLATILE.has(f)) volatile.push(`${key} ${f}`);
      else changed.push(f);
    }
    if (changed.length) section.changed.push({ id: key, fields: changed });
  }
  return section;
}

const byId = <T extends { id: string }>(items: T[], prefix = "") => new Map(items.map((x) => [`${prefix}${x.id}`, x]));

/** Grants or credentials of the identities both snapshots hold, keyed `<identity>#<id>`. */
function children<T extends { id: string }>(doc: Inventory, both: Set<string>, pick: (i: Identity) => T[] | undefined) {
  return new Map(doc.identities.filter((i) => both.has(i.id)).flatMap((i) => [...byId(pick(i) ?? [], `${i.id}#`)]));
}

export function diffSnapshots(before: Inventory, after: Inventory): Diff {
  const partial = (after.syncs ?? []).some((s) => !s.complete);
  const volatile: string[] = [];
  const b = byId(before.identities);
  const a = byId(after.identities);
  const both = new Set([...a.keys()].filter((k) => b.has(k)));
  return {
    identities: compare(b, a, partial, NESTED, volatile),
    grants: compare(children<Grant>(before, both, (i) => i.grants), children<Grant>(after, both, (i) => i.grants), partial, new Set(), volatile),
    credentials: compare(
      children<Credential>(before, both, (i) => i.credentials), children<Credential>(after, both, (i) => i.credentials),
      partial, new Set(), volatile,
    ),
    volatile,
    partial,
  };
}

/** One line per change: `+` added, `-` removed, `~` changed (with its fields). */
export function formatDiff(d: Diff): string[] {
  const lines: string[] = [];
  for (const [name, s] of [["identity", d.identities], ["grant", d.grants], ["credential", d.credentials]] as const) {
    lines.push(...s.added.map((k) => `+ ${name} ${k}`), ...s.removed.map((k) => `- ${name} ${k}`));
    lines.push(...s.changed.map((c) => `~ ${name} ${c.id}: ${c.fields.join(", ")}`));
  }
  if (d.volatile.length) lines.push(`  ${d.volatile.length} use time(s) moved`);
  if (d.partial) lines.push("  the newer sync was partial: removals are not reported");
  return lines;
}
