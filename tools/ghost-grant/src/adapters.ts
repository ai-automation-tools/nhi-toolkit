import type { Provider } from "./manifest.ts";

export type Status = "alive" | "dead" | "unknown";

// One provider check. Takes the raw token for the length of one request and returns only
// a status: the token never reaches a return value, an error message or a log line.
export type Adapter = (token: string, fetchFn: typeof fetch, timeoutMs?: number) => Promise<Status>;

const TIMEOUT_MS = 10_000;

// Runs one request with a deadline. Any throw (timeout, network error, unreadable body) is
// unknown, never dead.
async function ask(
  timeoutMs: number,
  call: (signal: AbortSignal) => Promise<Status>,
): Promise<Status> {
  // A plain setTimeout, not AbortSignal.timeout: that timer is unref'd, so on Node 22 a
  // request holding nothing else open lets the process exit before the timeout fires.
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(new DOMException("timed out", "TimeoutError")), timeoutMs);
  try {
    return await call(abort.signal);
  } catch {
    return "unknown";
  } finally {
    clearTimeout(timer);
  }
}

// GET /user is GitHub's whoami and changes nothing. 200 means the token still works, 401
// means GitHub refuses it. Anything else (403 rate limit, 5xx, timeout, network error) is
// unknown, never dead. GitHub's Credential Revocation API was not used: it revokes tokens,
// and GhostGrant only reads. A retired API version answers 410 Gone, which lands in unknown.
export const github: Adapter = (token, fetchFn, timeoutMs = TIMEOUT_MS) =>
  ask(timeoutMs, async (signal) => {
    const res = await fetchFn("https://api.github.com/user", {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2026-03-10",
        "User-Agent": "ghostgrant",
      },
      signal,
    });
    if (res.status === 200) return "alive";
    if (res.status === 401) return "dead";
    return "unknown";
  });

// The Slack errors that mean the token itself no longer works. Every other error
// (ratelimited, fatal_error, missing_scope, ...) says nothing about the token: unknown.
const SLACK_DEAD = new Set(["invalid_auth", "token_revoked", "token_expired", "account_inactive"]);

// auth.test is Slack's whoami and changes nothing. Slack answers HTTP 200 for most
// failures, so the verdict comes from the body: `ok: true` is alive, a dead error is dead.
// A 429, a 5xx or a body that isn't Slack's JSON is unknown.
export const slack: Adapter = (token, fetchFn, timeoutMs = TIMEOUT_MS) =>
  ask(timeoutMs, async (signal) => {
    const res = await fetchFn("https://slack.com/api/auth.test", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "User-Agent": "ghostgrant" },
      signal,
    });
    if (res.status !== 200) return "unknown";
    const body = (await res.json()) as { ok?: unknown; error?: unknown };
    if (body.ok === true) return "alive";
    if (body.ok === false && typeof body.error === "string" && SLACK_DEAD.has(body.error)) return "dead";
    return "unknown";
  });

export const ADAPTERS: Partial<Record<Provider, Adapter>> = { github, slack };
