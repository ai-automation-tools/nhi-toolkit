// A privileged non-human identity whose secret no PAM vault holds (OWASP NHI7, long-lived
// secrets): privileged by kind or by an admin grant, holding (or, for a directory account,
// presumed to hold) a secret, and with no `vaulted-by` link to any PAM record and no credential
// the source itself marks as vaulted. Needs an inventory that includes a PAM source, such as the
// hub's linked view; without one there is nothing to compare against and it says so.
import { IGA_PLATFORMS, PAM_PLATFORMS, type Finding, type Identity, type Inventory } from "@nhi-toolkit/core";

export const RULE = "unvaulted-privileged/no-vault";
const SECRET_TYPES = new Set(["api-key", "oauth-token", "personal-access-token", "access-key", "ssh-key", "password", "certificate"]);
const OWASP = "https://owasp.org/www-project-non-human-identities-top-10/";

export interface Result {
  findings: Finding[];
  notes: string[];
  summary: { privileged: number; vaulted: number; unvaulted: number; pamSources: string[] };
}

const admin = (i: Identity) => (i.grants ?? []).filter((g) => g.access === "admin");
const isPrivileged = (i: Identity) => i.kind === "privileged-account" || admin(i).length > 0;
const secrets = (i: Identity) => (i.credentials ?? []).filter((c) => SECRET_TYPES.has(c.type) && !c.revokedAt);
/** Holds a secret: one is recorded, or it's a directory account, which has a password even if no source lists it. */
const holdsSecret = (i: Identity) => secrets(i).length > 0 || (!(i.credentials ?? []).length && (i.kind === "service-account" || i.kind === "privileged-account"));
const isVaulted = (i: Identity) => (i.links ?? []).some((l) => l.rel === "vaulted-by") || (i.credentials ?? []).some((c) => c.location === "vault");

export function analyze(doc: Inventory): Result {
  const pamSources = [...new Set(doc.identities.filter((i) => PAM_PLATFORMS.has(i.platform)).map((i) => i.source?.instance ?? i.platform))].sort();
  const candidates = doc.identities.filter((i) =>
    !PAM_PLATFORMS.has(i.platform) && !IGA_PLATFORMS.has(i.platform) && i.status === "active" && isPrivileged(i) && holdsSecret(i));
  const unvaulted = candidates.filter((i) => !isVaulted(i));
  const summary = { privileged: candidates.length, vaulted: candidates.length - unvaulted.length, unvaulted: unvaulted.length, pamSources };
  if (!pamSources.length) {
    return { findings: [], notes: ["No PAM source in this inventory (sync one, e.g. `nhi sync safeguard:<name>`), so nothing can be shown as unvaulted."], summary };
  }
  const findings = unvaulted.map((i): Finding => {
    const held = secrets(i);
    const grants = admin(i).map((g) => `${g.resource} ${g.permission}`);
    return {
      id: `${RULE}:${i.id}`,
      identityId: i.id,
      ruleId: RULE,
      severity: held.length && grants.length ? "high" : "medium",
      title: `Privileged ${i.kind} "${i.displayName}" is vaulted nowhere`,
      evidence: [
        grants.length ? `Admin grants: ${grants.join(", ")}.` : `Kind ${i.kind}.`,
        held.length ? `Secrets: ${held.map((c) => c.id).join(", ")}.` : "No secret listed; a directory account has a password.",
        `No vaulted-by link to ${pamSources.join(", ")}.`,
      ].join(" "),
      remediation: `Onboard "${i.displayName}" to ${pamSources.join(" or ")} so the vault holds and rotates its secret; rotate the current secret once it is vaulted, or retire the identity if nothing uses it.`,
      status: "open",
      references: [OWASP],
      owaspNhi: ["NHI7"],
    };
  });
  return { findings, notes: [], summary };
}
