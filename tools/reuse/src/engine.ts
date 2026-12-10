// One secret, several users (OWASP NHI9, NHI reuse). Two signals the connectors record:
// - a vaulted account that several workloads can retrieve (Safeguard A2A registrations, as
//   `used-by` links): one rotation, one compromise and one log line serve them all;
// - the same credential fingerprint on more than one identity: a key copied between apps.
import type { Finding, Identity, Inventory } from "@nhi-toolkit/core";

export const RULES = { vault: "reuse/shared-vault-account", credential: "reuse/shared-credential" } as const;
const OWASP = "https://owasp.org/www-project-non-human-identities-top-10/";

export interface Result {
  findings: Finding[];
  notes: string[];
  summary: { checked: number; sharedVaultAccounts: number; sharedCredentials: number };
}

export function analyze(doc: Inventory): Result {
  const active = doc.identities.filter((i) => i.status === "active");
  const name = new Map(doc.identities.map((i) => [i.id, i.displayName]));
  const label = (id: string) => (name.has(id) ? `"${name.get(id)}"` : id);
  const findings: Finding[] = [];
  const add = (i: Identity, rule: string, severity: Finding["severity"], title: string, evidence: string, remediation: string) =>
    findings.push({ id: `${rule}:${i.id}`, identityId: i.id, ruleId: rule, severity, title, evidence, remediation, status: "open", references: [OWASP], owaspNhi: ["NHI9"] });

  let vault = 0;
  for (const i of active) {
    const users = [...new Set((i.links ?? []).filter((l) => l.rel === "used-by").map((l) => l.target))];
    if (users.length < 2) continue;
    vault++;
    add(i, RULES.vault, "medium", `${users.length} workloads share "${i.displayName}"`,
      `"${i.displayName}" (${i.platform}) can be retrieved by ${users.length} workloads: ${users.map(label).join(", ")}.`,
      `Give each workload its own account and narrow each A2A registration to the account it needs, so one rotation or one leak touches one workload.`);
  }

  const holders = new Map<string, Set<string>>();
  for (const i of active) for (const c of i.credentials ?? []) {
    if (!c.fingerprint || c.revokedAt) continue;
    holders.set(c.fingerprint, (holders.get(c.fingerprint) ?? new Set()).add(i.id));
  }
  let shared = 0;
  for (const [fp, ids] of holders) {
    if (ids.size < 2) continue;
    shared++;
    for (const id of ids) {
      const i = active.find((x) => x.id === id)!;
      const others = [...ids].filter((x) => x !== id);
      add(i, RULES.credential, "high", `"${i.displayName}" shares a credential`,
        `Credential ${fp} on "${i.displayName}" (${i.platform}) is also held by ${others.map(label).join(", ")}.`,
        `Issue "${i.displayName}" a credential of its own and revoke the shared one once every holder has moved.`);
    }
  }
  return { findings, notes: [], summary: { checked: active.length, sharedVaultAccounts: vault, sharedCredentials: shared } };
}
