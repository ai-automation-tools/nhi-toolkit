// Long-lived secrets on non-human identities (OWASP NHI7): a secret not created or rotated
// within the age limit, a long-lived key with no expiry, and a secret never used since it was
// issued. A secret a vault rotates on a schedule (rotationPolicy not "manual…") is left to the
// vault. Ages count from rotatedAt, else createdAt; a secret with neither is not judged. A secret
// whose target is archived (tag target-archived) outlived its use and is reported for removal.
import type { Credential, Finding, Identity, Inventory } from "@nhi-toolkit/core";

export const RULES = { old: "credential-age/too-old", noExpiry: "credential-age/no-expiry", unused: "credential-age/never-used", retired: "credential-age/target-archived" } as const;
export const DEFAULT_MAX_AGE_DAYS = 90;
/** A secret this old and never used is reported; younger ones may just be new. */
const UNUSED_GRACE_DAYS = 30;
const DAY = 86_400_000;
const SECRET_TYPES = new Set(["api-key", "oauth-token", "personal-access-token", "access-key", "ssh-key", "password", "certificate"]);
/** Kinds a platform lets live for ever unless an expiry is set. */
const LONG_LIVED = new Set(["api-key", "personal-access-token", "access-key"]);
const OWASP = "https://owasp.org/www-project-non-human-identities-top-10/";

export interface Options { now?: Date; maxAgeDays?: number }
export interface Result {
  findings: Finding[];
  notes: string[];
  summary: { secrets: number; vaultRotated: number; undated: number; tooOld: number; noExpiry: number; neverUsed: number; targetArchived: number };
}

const vaultRotated = (c: Credential) => !!c.rotationPolicy && !c.rotationPolicy.startsWith("manual");
const days = (from: string, now: Date) => Math.floor((now.getTime() - Date.parse(from)) / DAY);

export function analyze(doc: Inventory, opts: Options = {}): Result {
  const now = opts.now ?? new Date();
  const max = opts.maxAgeDays ?? DEFAULT_MAX_AGE_DAYS;
  const findings: Finding[] = [];
  const summary = { secrets: 0, vaultRotated: 0, undated: 0, tooOld: 0, noExpiry: 0, neverUsed: 0, targetArchived: 0 };
  const add = (i: Identity, c: Credential, rule: string, severity: Finding["severity"], title: string, evidence: string, remediation: string) =>
    findings.push({ id: `${rule}:${i.id}#${c.id}`, identityId: i.id, ruleId: rule, severity, title, evidence, remediation, status: "open", references: [OWASP], owaspNhi: ["NHI7"] });

  for (const i of doc.identities.filter((x) => x.status === "active")) {
    for (const c of (i.credentials ?? []).filter((x) => SECRET_TYPES.has(x.type) && !x.revokedAt)) {
      if (c.expiresAt && Date.parse(c.expiresAt) <= now.getTime()) continue;
      summary.secrets++;
      if (vaultRotated(c)) { summary.vaultRotated++; continue; }
      const what = `${c.type} ${c.id} on "${i.displayName}"`;
      if (i.tags?.includes("target-archived")) {
        summary.targetArchived++;
        add(i, c, RULES.retired, "low", `A ${c.type} on "${i.displayName}" outlived what it was for`, `The ${what} opens a target that is archived.`,
          `Delete the ${c.type} on "${i.displayName}" and the secret holding its other half; its target is archived.`);
      }
      if (LONG_LIVED.has(c.type) && !c.expiresAt) {
        summary.noExpiry++;
        add(i, c, RULES.noExpiry, "low", `A ${c.type} on "${i.displayName}" never expires`, `The ${what} has no expiry date.`,
          `Reissue the ${c.type} on "${i.displayName}" with an expiry, or replace it with a federated or short-lived credential.`);
      }
      const since = c.rotatedAt ?? c.createdAt;
      if (!since) { summary.undated++; continue; }
      const age = days(since, now);
      if (age > max) {
        summary.tooOld++;
        add(i, c, RULES.old, age > 4 * max ? "high" : "medium", `A ${c.type} on "${i.displayName}" is ${age} days old`,
          `The ${what} was ${c.rotatedAt ? "last rotated" : "issued"} ${since.slice(0, 10)}, ${age} days ago; the limit is ${max}.`,
          `Rotate the ${c.type} on "${i.displayName}" and retire the old one, or move it to a vault that rotates it.`);
      }
      if (c.lastUsedAt === null && age > UNUSED_GRACE_DAYS) {
        summary.neverUsed++;
        add(i, c, RULES.unused, "medium", `A ${c.type} on "${i.displayName}" was never used`, `The ${what} is ${age} days old and has no recorded use.`,
          `Revoke the ${c.type} on "${i.displayName}"; nothing has used it.`);
      }
    }
  }
  const notes = summary.undated ? [`${summary.undated} secret(s) carry no creation or rotation date, so their age isn't judged.`] : [];
  return { findings, notes, summary };
}
