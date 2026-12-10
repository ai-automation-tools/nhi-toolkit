// Linking across sources (ADR-002: link, don't merge). Mappers give each identity exact
// correlation keys; two identities from different sources that share a key are the same account
// seen twice, and get links, never a merged record. Keys are compared exactly, after the one
// normalisation `correlationKey` applies; there is no fuzzy matching.
import type { Identity, LinkRel } from "./types.ts";

export const KEY_PREFIXES = ["sid", "dn", "upn", "pam", "appid", "email"] as const;
export type KeyPrefix = (typeof KEY_PREFIXES)[number];

/** Platforms whose records vault a credential, and those that govern an identity. */
export const PAM_PLATFORMS = new Set(["safeguard", "cyberark", "beyondtrust"]);
export const IGA_PLATFORMS = new Set(["identityiq", "sailpoint", "saviynt", "one-identity-manager"]);

/** A key in its one comparable form: SIDs upper-case, everything else lower-case and trimmed. */
export function correlationKey(prefix: KeyPrefix, value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  return prefix === "sid" ? (/^S-1-[0-9-]+$/i.test(v) ? `sid:${v.toUpperCase()}` : null) : `${prefix}:${v.toLowerCase()}`;
}

const sourceOf = (i: Identity) => i.source?.instance ?? i.platform;
const role = (i: Identity) => (PAM_PLATFORMS.has(i.platform) ? "pam" : IGA_PLATFORMS.has(i.platform) ? "iga" : "other");

/** The rel from `a` to `b` when they share a key: a vaulted or governed record says so; else same-as. */
function relTo(a: Identity, b: Identity): LinkRel {
  if (role(b) === "pam" && role(a) !== "pam") return "vaulted-by";
  if (role(b) === "iga" && role(a) !== "iga") return "governed-by";
  return "same-as";
}

/** New identities with links added for every shared key across sources; the input is untouched. */
export function linkIdentities(ids: readonly Identity[]): Identity[] {
  const byKey = new Map<string, Identity[]>();
  for (const i of ids) for (const k of new Set(i.correlationKeys ?? [])) byKey.set(k, [...(byKey.get(k) ?? []), i]);
  return ids.map((a) => {
    const have = new Set((a.links ?? []).map((l) => `${l.rel} ${l.target}`));
    const added: { rel: LinkRel; target: string }[] = [];
    for (const k of new Set(a.correlationKeys ?? [])) {
      for (const b of byKey.get(k) ?? []) {
        if (b.id === a.id || sourceOf(b) === sourceOf(a)) continue;
        const link = { rel: relTo(a, b), target: b.id };
        if (have.has(`${link.rel} ${link.target}`)) continue;
        have.add(`${link.rel} ${link.target}`);
        added.push(link);
      }
    }
    return added.length ? { ...a, links: [...(a.links ?? []), ...added] } : a;
  });
}
