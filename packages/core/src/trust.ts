// Who may sign in to a cloud role or app without a secret, recorded as identity tags so the
// published schema doesn't change. tools/federation-trust reads them:
//   oidc-trust:<issuer>|<subject>  one per trusted subject; an empty subject means no condition
//   trust:any-principal            any AWS principal, with no condition narrowing it
//   trust-unread:<issuer>          a subject condition this can't read
//   trust-read                     the role's trust policy was read (AWS only)

/** `exact` says the source compares the subject literally, so a `*` or `?` in it matches only itself. */
export function oidcTrustTag(issuer: string, subject: string, exact = false): string {
  const literal = exact ? subject.replace(/[*?]/g, (c) => (c === "*" ? "%2A" : "%3F")) : subject;
  return `oidc-trust:${issuer.replace(/^https?:\/\//, "").replace(/\/+$/, "")}|${literal}`;
}
