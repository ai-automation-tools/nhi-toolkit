// Static secrets where federation would do (OWASP NHI4, insecure authentication): an identity on a
// cloud that offers workload identity federation (Entra ID, AWS, Google Cloud) still holding a
// secret it has to keep, and, worse, a secret kept beside a federated credential that already
// works without one. Certificates aren't counted: no secret crosses the wire.
import type { Credential, Finding, Identity, Inventory } from "@nhi-toolkit/core";

export const RULES = { static: "prefer-federated/static-secret", redundant: "prefer-federated/secret-beside-federation" } as const;
const OWASP = "https://owasp.org/www-project-non-human-identities-top-10/";

/** Per cloud: which credentials are static secrets, which are federated, and what to move to. */
const CLOUDS: Record<string, { secret: (c: Credential) => boolean; federated: (c: Credential) => boolean; instead: string }> = {
  "azure-entra": {
    secret: (c) => c.type === "api-key" || c.type === "password",
    federated: (c) => c.id.startsWith("federatedIdentityCredential/"),
    instead: "a managed identity, or a federated identity credential trusting the workload's own issuer",
  },
  aws: {
    secret: (c) => c.type === "access-key",
    federated: () => false,
    instead: "an IAM role the workload assumes through OIDC federation (or IAM Roles Anywhere off AWS)",
  },
  gcp: {
    secret: (c) => c.managedBy === "user" || c.type === "api-key",
    federated: () => false,
    instead: "Workload Identity Federation, or the service account attached to the workload",
  },
};

export interface Result {
  findings: Finding[];
  notes: string[];
  summary: { checked: number; withSecret: number; staticSecret: number; besideFederation: number };
}

export function analyze(doc: Inventory): Result {
  const findings: Finding[] = [];
  const summary = { checked: 0, withSecret: 0, staticSecret: 0, besideFederation: 0 };
  const add = (i: Identity, rule: string, severity: Finding["severity"], title: string, evidence: string, remediation: string) =>
    findings.push({ id: `${rule}:${i.id}`, identityId: i.id, ruleId: rule, severity, title, evidence, remediation, status: "open", references: [OWASP], owaspNhi: ["NHI4"] });

  for (const i of doc.identities) {
    const cloud = CLOUDS[i.platform];
    if (!cloud || i.status !== "active") continue;
    summary.checked++;
    const live = (i.credentials ?? []).filter((c) => !c.revokedAt);
    const secrets = live.filter(cloud.secret);
    if (!secrets.length) continue;
    summary.withSecret++;
    const list = secrets.map((c) => c.id).join(", ");
    if (live.some(cloud.federated)) {
      summary.besideFederation++;
      add(i, RULES.redundant, "high", `"${i.displayName}" keeps a secret beside its federated credential`,
        `${i.displayName} has a federated credential and still holds ${secrets.length} static secret(s): ${list}.`,
        `Check nothing still signs in to "${i.displayName}" with the secret, then delete it: the federated credential needs none.`);
    } else {
      summary.staticSecret++;
      add(i, RULES.static, "medium", `"${i.displayName}" signs in with a static secret`,
        `${i.displayName} holds ${secrets.length} static secret(s) on ${i.platform}: ${list}.`,
        `Move the workload behind "${i.displayName}" to ${cloud.instead}, then delete the secret.`);
    }
  }
  return { findings, notes: [], summary };
}
