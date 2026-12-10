// Who owns an identity seen in several sources. Records linked by a shared key (same-as,
// vaulted-by, governed-by) are one account; each source may name an owner, and a precedence list
// says whose word wins: by default the IGA, then the PAM, then the directory or platform itself
// (its own owner field, a sponsor or an owner tag). The winner is recorded in `provenance`;
// sources naming a different owner become a conflict for the analyzers to report.
import { IGA_PLATFORMS, PAM_PLATFORMS } from "./correlate.ts";
import type { Identity } from "./types.ts";

export type OwnerSource = "iga" | "pam" | "directory";
export const DEFAULT_OWNER_PRECEDENCE: readonly OwnerSource[] = ["iga", "pam", "directory"];

export interface OwnerConflict {
  /** Every identity in the linked group, sorted. */
  identities: string[];
  /** Each distinct owner named, with the identity and source that named it. */
  claims: { identityId: string; source: string; owner: NonNullable<Identity["owner"]> }[];
}

const roleOf = (i: Identity): OwnerSource => (IGA_PLATFORMS.has(i.platform) ? "iga" : PAM_PLATFORMS.has(i.platform) ? "pam" : "directory");
const sourceOf = (i: Identity) => i.source?.instance ?? i.platform;
/** Two owners are the same person when their emails match, else their names (case ignored). */
const ownerKey = (o: NonNullable<Identity["owner"]>) => (o.email ?? o.name ?? o.team ?? "").toLowerCase();

/** Linked groups: identities joined by any link except used-by (a user isn't the same account). */
function groups(ids: readonly Identity[]): Identity[][] {
  const parent = new Map(ids.map((i) => [i.id, i.id]));
  const find = (x: string): string => (parent.get(x) === x ? x : find(parent.get(x)!));
  for (const i of ids) {
    for (const l of i.links ?? []) if (l.rel !== "used-by" && parent.has(l.target)) parent.set(find(i.id), find(l.target));
  }
  const out = new Map<string, Identity[]>();
  for (const i of ids) out.set(find(i.id), [...(out.get(find(i.id)) ?? []), i]);
  return [...out.values()];
}

/**
 * New identities where each linked group's owner comes from the highest-precedence source that
 * names one, recorded in `provenance`; a group no source names keeps each record's own owner
 * state. Returns the conflicts too: groups whose sources name different people.
 */
export function resolveOwners(ids: readonly Identity[], precedence: readonly OwnerSource[] = DEFAULT_OWNER_PRECEDENCE): { identities: Identity[]; conflicts: OwnerConflict[] } {
  const rank = (i: Identity) => { const r = precedence.indexOf(roleOf(i)); return r === -1 ? precedence.length : r; };
  const resolved = new Map<string, Identity>();
  const conflicts: OwnerConflict[] = [];
  for (const group of groups(ids)) {
    const named = group.filter((i) => i.owner && ownerKey(i.owner)).sort((a, b) => rank(a) - rank(b));
    if (group.length > 1 && named.length) {
      const winner = named[0];
      for (const i of group) {
        const provenance = [...(i.provenance ?? []).filter((p) => p.field !== "owner"), { field: "owner", source: sourceOf(winner) }];
        resolved.set(i.id, { ...i, owner: winner.owner, provenance });
      }
      const distinct = new Map(named.map((i) => [ownerKey(i.owner!), i]));
      if (distinct.size > 1) {
        conflicts.push({
          identities: group.map((i) => i.id).sort(),
          claims: [...distinct.values()].map((i) => ({ identityId: i.id, source: sourceOf(i), owner: i.owner! })),
        });
      }
    }
  }
  return { identities: ids.map((i) => resolved.get(i.id) ?? i), conflicts };
}

export function checkPrecedence(value: unknown): OwnerSource[] {
  const ok = Array.isArray(value) && value.length > 0 && value.every((v) => (DEFAULT_OWNER_PRECEDENCE as readonly unknown[]).includes(v)) && new Set(value).size === value.length;
  if (!ok) throw new Error(`ownership precedence must list some of ${DEFAULT_OWNER_PRECEDENCE.join(", ")}, each once`);
  return value as OwnerSource[];
}
