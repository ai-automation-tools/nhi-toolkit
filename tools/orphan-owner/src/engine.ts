// Non-human identities nobody answers for (OWASP NHI1, improper offboarding): no owner on record,
// an owner who has left (their own account disabled in the source), or sources that name
// different owners for the same linked account (the hub's x.nhi-hub.ownerConflicts). Records the
// hub links as one account are reported once.
import { IGA_PLATFORMS, PAM_PLATFORMS, type Finding, type Identity, type Inventory, type OwnerConflict } from "@nhi-toolkit/core";

export const RULES = { none: "orphan-owner/no-owner", unknown: "orphan-owner/owner-unknown", left: "orphan-owner/owner-left", conflict: "orphan-owner/owner-conflict" } as const;
const OWASP = "https://owasp.org/www-project-non-human-identities-top-10/";

export interface Result {
  findings: Finding[];
  notes: string[];
  summary: { checked: number; noOwner: number; ownerUnknown: number; ownerLeft: number; conflicts: number };
}

const who = (o: NonNullable<Identity["owner"]>) => o.name ?? o.email ?? o.team ?? "someone";
const finding = (i: Identity, rule: string, severity: Finding["severity"], title: string, evidence: string, remediation: string): Finding => ({
  id: `${rule}:${i.id}`, identityId: i.id, ruleId: rule, severity, title, evidence, remediation, status: "open", references: [OWASP], owaspNhi: ["NHI1"],
});

export function analyze(doc: Inventory): Result {
  // Directory and platform records first, so a linked IGA or PAM mirror is the one skipped.
  const mirror = (i: Identity) => IGA_PLATFORMS.has(i.platform) || PAM_PLATFORMS.has(i.platform);
  const active = doc.identities.filter((i) => i.status === "active").sort((a, b) => Number(mirror(a)) - Number(mirror(b)));
  const covered = new Set<string>();
  const findings: Finding[] = [];
  let checked = 0;
  for (const i of active) {
    if (covered.has(i.id)) continue;
    checked++;
    for (const l of i.links ?? []) if (l.rel !== "used-by") covered.add(l.target);
    const source = i.provenance?.find((p) => p.field === "owner")?.source ?? i.source?.instance ?? i.platform;
    if (i.owner === null) {
      findings.push(finding(i, RULES.none, "high", `"${i.displayName}" has no owner`, `${source} records no owner for this ${i.kind}.`,
        `Name an accountable owner for "${i.displayName}" in ${source}, or retire it if nobody claims it.`));
    } else if (i.owner === undefined) {
      findings.push(finding(i, RULES.unknown, "low", `No source records an owner for "${i.displayName}"`, `${i.source?.instance ?? i.platform} keeps no owner field, and no linked source names one.`,
        `Sync the IGA or directory that governs "${i.displayName}" so its owner is known, or record one.`));
    } else if (i.owner.active === false) {
      findings.push(finding(i, RULES.left, "high", `The owner of "${i.displayName}" has left`, `${who(i.owner)} is disabled in ${source}, yet ${i.displayName} is active.`,
        `Reassign "${i.displayName}" to a current owner in ${source}; if nobody takes it, disable it and rotate its secrets.`));
    }
  }
  const conflicts = (((doc.x?.["nhi-hub"] ?? {}) as { ownerConflicts?: OwnerConflict[] }).ownerConflicts ?? []);
  const byId = new Map(doc.identities.map((i) => [i.id, i]));
  for (const c of conflicts) {
    const i = c.identities.map((id) => byId.get(id)).find((x) => x && !mirror(x)) ?? byId.get(c.identities[0]);
    if (!i) continue;
    findings.push(finding(i, RULES.conflict, "medium", `Sources disagree on who owns "${i.displayName}"`,
      c.claims.map((cl) => `${cl.source} says ${who(cl.owner)}`).join("; ") + ".",
      `Agree one owner for "${i.displayName}" and correct the other source${c.claims.length > 2 ? "s" : ""}.`));
  }
  const count = (rule: string) => findings.filter((f) => f.ruleId === rule).length;
  return {
    findings,
    notes: [],
    summary: { checked, noOwner: count(RULES.none), ownerUnknown: count(RULES.unknown), ownerLeft: count(RULES.left), conflicts: count(RULES.conflict) },
  };
}
