// Third-party apps holding access (OWASP NHI3, vulnerable third-party NHI): an app another
// publisher controls, tagged "third-party" by its connector (an Entra service principal another
// tenant publishes; a GitHub App installation), with admin or write access, or with access and no
// use in the source's window. A vendor breach is a breach of what the vendor's app can reach.
import type { Finding, Identity, Inventory } from "@nhi-toolkit/core";

export const RULES = { admin: "third-party-app/admin-access", write: "third-party-app/write-access", unused: "third-party-app/unused" } as const;
const OWASP = "https://owasp.org/www-project-non-human-identities-top-10/";

export interface Result {
  findings: Finding[];
  notes: string[];
  summary: { thirdParty: number; admin: number; write: number; unused: number };
}

const publisher = (i: Identity) => {
  const p = i.tags?.find((t) => t.startsWith("publisher:"))?.slice("publisher:".length);
  return `${p ? `published by ${p}` : "published outside your organisation"}${i.tags?.includes("verified-publisher") ? " (verified)" : ""}`;
};

export function analyze(doc: Inventory): Result {
  const findings: Finding[] = [];
  const apps = doc.identities.filter((i) => i.status === "active" && i.tags?.includes("third-party"));
  const summary = { thirdParty: apps.length, admin: 0, write: 0, unused: 0 };
  const add = (i: Identity, rule: string, severity: Finding["severity"], title: string, evidence: string, remediation: string) =>
    findings.push({ id: `${rule}:${i.id}`, identityId: i.id, ruleId: rule, severity, title, evidence, remediation, status: "open", references: [OWASP], owaspNhi: ["NHI3"] });

  for (const i of apps) {
    const grants = i.grants ?? [];
    const admin = grants.filter((g) => g.access === "admin");
    const write = grants.filter((g) => g.access === "write");
    const where = `"${i.displayName}" (${i.platform}, ${publisher(i)})`;
    if (admin.length) {
      summary.admin++;
      add(i, RULES.admin, "high", `Third-party app "${i.displayName}" has admin access`, `${where} holds ${admin.map((g) => g.permission).join(", ")}.`,
        `Confirm "${i.displayName}" needs admin access and who at the vendor answers for it; narrow it to what it uses, or remove the app.`);
    } else if (write.length) {
      summary.write++;
      add(i, RULES.write, "medium", `Third-party app "${i.displayName}" can write`, `${where} holds ${write.map((g) => g.permission).join(", ")}.`,
        `Check "${i.displayName}" still needs to write; narrow it to read or to selected resources where the platform allows.`);
    }
    if (grants.length && i.lastUsedAt === null) {
      summary.unused++;
      add(i, RULES.unused, "medium", `Third-party app "${i.displayName}" hasn't been used`, `${where} has ${grants.length} grant(s) and no recorded use in the source's window.`,
        `Remove "${i.displayName}" or revoke its consent; an unused vendor app is access with no purpose.`);
    }
  }
  return { findings, notes: apps.length ? [] : ["No identity is tagged third-party: export Entra applications alongside service principals, or sync GitHub."], summary };
}
