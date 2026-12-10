// Access that grew between two snapshots of one source (OWASP NHI5, overprivileged NHI): a
// grant added or raised to write or admin, an identity that appears already holding admin, and a
// secret issued to an identity that was already there. Only growth is reported, so a partial
// sync (which may miss records) can't raise a false finding.
import type { Access, Finding, Identity, Inventory } from "@nhi-toolkit/core";

export const RULES = {
  admin: "drift/admin-grant", write: "drift/write-grant", identity: "drift/new-privileged-identity", secret: "drift/new-secret",
} as const;
const OWASP = "https://owasp.org/www-project-non-human-identities-top-10/";
const RANK: Partial<Record<Access, number>> = { read: 1, write: 2, admin: 3 };
const rank = (a?: Access) => (a ? RANK[a] ?? 0 : 0);

export interface Result {
  findings: Finding[];
  notes: string[];
  summary: { from: string; to: string; adminGrants: number; writeGrants: number; newPrivileged: number; newSecrets: number };
}

export function analyze(before: Inventory, after: Inventory): Result {
  const from = before.generatedAt;
  const to = after.generatedAt;
  const findings: Finding[] = [];
  const summary = { from, to, adminGrants: 0, writeGrants: 0, newPrivileged: 0, newSecrets: 0 };
  const add = (i: Identity, key: string, rule: string, severity: Finding["severity"], title: string, evidence: string, remediation: string) =>
    findings.push({ id: `${rule}:${i.id}#${key}@${to}`, identityId: i.id, ruleId: rule, severity, title, evidence, remediation, status: "open", references: [OWASP], owaspNhi: ["NHI5"] });
  const window = `between ${from.slice(0, 10)} and ${to.slice(0, 10)}`;
  const was = new Map(before.identities.map((i) => [i.id, i]));

  for (const i of after.identities.filter((x) => x.status === "active")) {
    const old = was.get(i.id);
    if (!old) {
      const admin = (i.grants ?? []).filter((g) => g.access === "admin");
      if (admin.length) {
        summary.newPrivileged++;
        add(i, "identity", RULES.identity, "medium", `New identity "${i.displayName}" arrived with admin access`,
          `${i.displayName} appeared ${window} holding ${admin.map((g) => g.permission).join(", ")}.`,
          `Confirm who created "${i.displayName}" and why it needs admin access from day one.`);
      }
      continue;
    }
    const oldGrants = new Map((old.grants ?? []).map((g) => [g.id, g]));
    for (const g of i.grants ?? []) {
      const prev = oldGrants.get(g.id);
      if (rank(g.access) < 2 || rank(g.access) <= rank(prev?.access)) continue;
      const how = prev ? `was raised from ${prev.access ?? "unknown"} to ${g.access}` : "was added";
      const admin = g.access === "admin";
      summary[admin ? "adminGrants" : "writeGrants"]++;
      add(i, g.id, admin ? RULES.admin : RULES.write, admin ? "high" : "medium", `"${i.displayName}" gained ${g.access} access: ${g.permission}`,
        `${g.permission} on ${g.resource} ${how} ${window}.`,
        `Check the change to "${i.displayName}" was approved; if not, remove ${g.permission} and find who granted it.`);
    }
    const oldCreds = new Set((old.credentials ?? []).map((c) => c.id));
    for (const c of (i.credentials ?? []).filter((x) => !oldCreds.has(x.id) && !x.revokedAt)) {
      summary.newSecrets++;
      add(i, c.id, RULES.secret, "low", `New ${c.type} on "${i.displayName}"`, `${c.type} ${c.id} was issued ${window}.`,
        `Check the new ${c.type} on "${i.displayName}" is expected (a rotation retires the old one); a surprise secret can be a foothold.`);
    }
  }
  const notes = before.identities.length && after.identities.length ? [] : ["One of the snapshots holds no identities: nothing to compare."];
  return { findings, notes, summary };
}
