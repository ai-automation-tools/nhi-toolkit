// People signing in through non-human identities (OWASP NHI10, human use of NHI). A connector tags
// an identity `interactive-use:<date>` when its source records a sign-in with a person present
// through an identity built for unattended use: today, an Entra app that holds only application
// permissions yet shows a delegated client sign-in. Whoever signed in borrowed the app's access,
// and their actions read as the app's in every log after.
import type { Finding, Identity, Inventory } from "@nhi-toolkit/core";

export const RULES = { interactive: "human-use/interactive-sign-in" } as const;
const OWASP = "https://owasp.org/www-project-non-human-identities-top-10/";
const TAG = "interactive-use:";

export interface Result {
  findings: Finding[];
  notes: string[];
  summary: { checked: number; interactive: number };
}

const lastInteractive = (i: Identity) => i.tags?.filter((t) => t.startsWith(TAG)).map((t) => t.slice(TAG.length)).sort().pop();

export function analyze(doc: Inventory): Result {
  const active = doc.identities.filter((i) => i.status === "active");
  const findings: Finding[] = [];
  for (const i of active) {
    const at = lastInteractive(i);
    if (!at) continue;
    const admin = (i.grants ?? []).filter((g) => g.access === "admin");
    findings.push({
      id: `${RULES.interactive}:${i.id}`, identityId: i.id, ruleId: RULES.interactive,
      severity: admin.length ? "high" : "medium",
      title: `A person signed in through "${i.displayName}"`,
      evidence: `"${i.displayName}" (${i.platform}) is built for unattended use, yet its source records a sign-in with a person present, last on ${at}.`
        + (admin.length ? ` It holds admin access: ${admin.map((g) => g.permission).join(", ")}.` : ""),
      remediation: `Find who signed in through "${i.displayName}" in the platform's sign-in log, give them access of their own, then block people from signing in through it (in Entra ID: no delegated permissions, user assignment required, or a Conditional Access policy for the app).`,
      status: "open", references: [OWASP], owaspNhi: ["NHI10"],
    });
  }
  const notes = findings.length ? [] : ["No source recorded a person signing in through a non-human identity. Entra ID records it when its sign-in report (AuditLog.Read.All, P1 or P2) is part of the sync; other sources don't record it yet."];
  return { findings, notes, summary: { checked: active.length, interactive: findings.length } };
}
