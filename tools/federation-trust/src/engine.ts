// Federation trust (OWASP NHI6). A role or app that a pipeline signs in to with OIDC holds no
// secret: its trust decides who may use it. This judges the trust tags core's AWS and Entra mappers
// record (packages/core/src/trust.ts). GitHub Actions subjects are read in full; any other issuer is
// judged only for a missing subject or a bare `*`. It reads no IAM policy beyond that.
import type { Finding, Identity, Inventory } from "@nhi-toolkit/core";

export const RULES = {
  anyPrincipal: "federation-trust/any-principal",
  noSubject: "federation-trust/no-subject",
  wildcard: "federation-trust/wildcard-subject",
  anyRef: "federation-trust/any-ref",
  pullRequest: "federation-trust/pull-request",
} as const;

export interface Result {
  findings: Finding[];
  notes: string[];
  summary: { checked: number; federated: number; withoutTrustDetail: number; flagged: number };
}

const GITHUB = /^token\.actions\.githubusercontent\.com(\/|$)/;
const NARROW = "repo:<owner>/<repo>:environment:<environment>";
const REFS = ["https://owasp.org/www-project-non-human-identities-top-10/2025/6-insecure-cloud-deployment-configurations/"];

type Rule = (typeof RULES)[keyof typeof RULES];

/** The rule one trusted subject breaks, if any. */
function judge(issuer: string, subject: string, canChange: boolean): Rule | undefined {
  if (!subject) return RULES.noSubject;
  if (/^\*+$/.test(subject)) return RULES.wildcard;
  if (!GITHUB.test(issuer)) return undefined;
  if (!subject.startsWith("repo:")) {
    // `*:ref:…` or `re*` reaches every owner; another claim template is left alone.
    const fixed = subject.split(/[*?]/)[0];
    return fixed !== subject && "repo:".startsWith(fixed) ? RULES.wildcard : undefined;
  }
  const [repo, ...rest] = subject.slice(5).split(":");
  const context = rest.join(":");
  const [owner, name] = repo.split("/");
  if (/[*?]/.test(owner) || name === "*") return RULES.wildcard;
  if (/^(\*|ref:(refs\/((heads|tags)\/)?)?\*)$/.test(context) || (!rest.length && repo.endsWith("*"))) return RULES.anyRef;
  return context === "pull_request" && canChange ? RULES.pullRequest : undefined;
}

export function analyze(doc: Inventory): Result {
  const active = doc.identities.filter((i) => i.status === "active");
  const findings: Finding[] = [];
  const add = (i: Identity, rule: Rule, key: string, title: string, evidence: string, remediation: string) => {
    const admin = (i.grants ?? []).some((g) => g.access === "admin");
    const severity = admin ? "critical" : rule === RULES.anyRef || rule === RULES.pullRequest ? "medium" : "high";
    findings.push({ id: `${rule}:${i.id}${key}`, identityId: i.id, ruleId: rule, severity, title,
      evidence: admin ? `${evidence} It holds admin access.` : evidence, remediation, status: "open", references: REFS, owaspNhi: ["NHI6"] });
  };

  let federated = 0;
  let missing = 0;
  let unread = 0;
  for (const i of active) {
    const tags = i.tags ?? [];
    const oidc = tags.filter((t) => t.startsWith("oidc-trust:"));
    const open = tags.includes("trust:any-principal");
    const skipped = tags.some((t) => t.startsWith("trust-unread:"));
    if (skipped) unread++;
    // An AWS role with no trust policy read, or an app with a federated credential and no trust tag.
    const role = i.id.startsWith("aws:") && i.id.includes(":role/") && !tags.includes("trust-read");
    const app = !oidc.length && !skipped && (i.credentials ?? []).some((c) => c.id.startsWith("federatedIdentityCredential/"));
    if (role || app) missing++;
    if (oidc.length || open || skipped || app) federated++;

    const canChange = (i.grants ?? []).some((g) => g.access === "write" || g.access === "admin");
    const who = `"${i.displayName}" (${i.platform})`;
    if (open) {
      add(i, RULES.anyPrincipal, "", `Any AWS principal can assume "${i.displayName}"`,
        `The trust policy of ${who} allows any AWS principal, with no condition narrowing who.`,
        `Name the exact role or account in Principal, or add an aws:PrincipalArn or aws:PrincipalOrgID condition.`);
    }
    for (const tag of oidc) {
      const at = tag.indexOf("|");
      const issuer = tag.slice("oidc-trust:".length, at);
      const subject = tag.slice(at + 1);
      const rule = judge(issuer, subject, canChange);
      if (!rule) continue;
      const narrower = GITHUB.test(issuer) ? NARROW : "the one subject this workload signs in with";
      const [title, why] = {
        [RULES.noSubject]: [`trusts ${issuer} with no subject condition`, "no condition on the subject, so any token from that issuer with the right audience signs in"],
        [RULES.wildcard]: [`trusts a wildcard subject`, `subject "${subject}", which matches repositories or owners beyond the intended one`],
        [RULES.anyRef]: [`trusts any ref of a repository`, `subject "${subject}", so any branch, tag or pull request signs in`],
        [RULES.pullRequest]: [`lets pull requests sign in with write access`, `subject "${subject}", and it holds write or admin access`],
        [RULES.anyPrincipal]: ["", ""],
      }[rule];
      add(i, rule, `:${issuer}|${subject}`, `"${i.displayName}" ${title}`, `${who} trusts ${issuer} with ${why}.`,
        `Set the subject condition to ${narrower}, compared exactly.`);
    }
  }

  const notes = [
    ...(missing ? [`${missing} role(s) or app(s) have no trust detail recorded (an old export, or a source that doesn't record it), so a clean result doesn't cover them.`] : []),
    ...(unread ? [`${unread} identity(ies) have a subject condition this can't read; check them by hand.`] : []),
  ];
  return { findings, notes, summary: { checked: active.length, federated, withoutTrustDetail: missing, flagged: new Set(findings.map((f) => f.identityId)).size } };
}
