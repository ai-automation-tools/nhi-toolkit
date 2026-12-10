// Hygiene for text that came from outside: secret-shaped strings and control characters.
// Browser-safe: no Node built-ins.

// Shapes of real provider secrets. Matching any of them means someone pasted the secret
// instead of its identifier.
const SECRET_SHAPES = [
  /gh[pousr]_[A-Za-z0-9]{30,}/, // GitHub classic and app tokens
  /github_pat_[A-Za-z0-9_]{30,}/, // GitHub fine-grained tokens
  /xox[abposre]-[A-Za-z0-9-]{10,}/, // Slack tokens
  /^[A-Za-z0-9/+]{40}$/, // AWS secret access key
  /^00[A-Za-z0-9_-]{40}$/, // Okta API token
  /AIza[0-9A-Za-z_-]{35}/, // Google API key
  /ya29\.[0-9A-Za-z_-]{20,}/, // Google OAuth access token
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];

export function looksLikeSecret(s: string): boolean {
  return SECRET_SHAPES.some((re) => re.test(s));
}

// Every string in the document, keys included, with a path for error messages.
export function* strings(v: unknown, path: string): Generator<[string, string]> {
  if (typeof v === "string") yield [path, v];
  else if (Array.isArray(v)) for (const [i, x] of v.entries()) yield* strings(x, `${path}[${i}]`);
  else if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v)) {
      yield [`${path}.${k} (key)`, k];
      yield* strings(x, `${path}.${k}`);
    }
}

/** Source text with control characters blanked, before it reaches a terminal, a draft or a model. */
export const clean = (v: unknown) => String(v).replace(/\p{Cc}/gu, " ");
