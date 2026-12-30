import { createHash, createHmac } from "node:crypto";
import type { Provider } from "./manifest.ts";

export type Status = "alive" | "dead" | "unknown";

// One provider check. Takes the raw token for the length of one request and returns only
// a status: the token never reaches a return value, an error message or a log line. `now` is
// for AWS alone, which signs the time into each request.
export type Adapter = (token: string, fetchFn: typeof fetch, timeoutMs?: number, now?: Date) => Promise<Status>;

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

export type AwsKey = { id: string; secret: string; session?: string };

// An AWS key is two or three values, so its stdin line joins them with colons, which none of
// them can contain: <access key ID>:<secret access key>, then :<session token> for a temporary
// (ASIA) key. Anything else is undefined and never sent: STS gives a temporary key without its
// session token the same answer as a deleted key, which would read as dead.
export function parseAwsKey(line: string): AwsKey | undefined {
  const m = /^(?:(AKIA[A-Z0-9]{16}):([A-Za-z0-9/+]{40})|(ASIA[A-Z0-9]{16}):([A-Za-z0-9/+]{40}):([A-Za-z0-9/+=]+))$/.exec(line);
  if (!m) return undefined;
  return m[1] ? { id: m[1], secret: m[2] } : { id: m[3], secret: m[4], session: m[5] };
}

const STS_HOST = "sts.amazonaws.com";
const STS_BODY = "Action=GetCallerIdentity&Version=2011-06-15";

// Signature Version 4 for the one request this file sends to AWS. The secret access key only
// derives the signature; it isn't in the request.
function signSts(key: AwsKey, now: Date): Record<string, string> {
  const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
  const hmac = (k: string | Buffer, s: string) => createHmac("sha256", k).update(s).digest();
  const time = now.toISOString().replace(/[-:]|\.\d{3}/g, ""); // 20261229T120000Z
  const day = time.slice(0, 8);
  const scope = `${day}/us-east-1/sts/aws4_request`;
  const headers: Record<string, string> = {
    "content-type": "application/x-www-form-urlencoded; charset=utf-8",
    host: STS_HOST,
    "x-amz-date": time,
    ...(key.session && { "x-amz-security-token": key.session }),
  }; // already in the sorted order signing needs
  const names = Object.keys(headers).join(";");
  const lines = Object.entries(headers).map(([k, v]) => `${k}:${v}\n`).join("");
  const request = ["POST", "/", "", lines, names, sha256(STS_BODY)].join("\n");
  const signingKey = [day, "us-east-1", "sts", "aws4_request"].reduce<string | Buffer>(hmac, `AWS4${key.secret}`);
  const signature = hmac(signingKey, ["AWS4-HMAC-SHA256", time, scope, sha256(request)].join("\n")).toString("hex");
  delete headers.host; // fetch sets Host itself
  return {
    ...headers,
    Authorization: `AWS4-HMAC-SHA256 Credential=${key.id}/${scope}, SignedHeaders=${names}, Signature=${signature}`,
  };
}

// The STS errors that mean the key itself no longer works: deleted or deactivated, or a
// temporary key past its expiry. SignatureDoesNotMatch isn't one: that key ID still exists.
const AWS_DEAD = new Set(["InvalidClientTokenId", "ExpiredToken", "ExpiredTokenException"]);

// GetCallerIdentity is AWS's whoami: it changes nothing and no policy can deny it. Both verdicts
// need STS's own XML, so a proxy's 200 or 403 page is unknown.
// ponytail: asks the commercial partition only, where a GovCloud or China key reads as dead;
// those need their own STS hosts and a manifest field naming the partition.
export const aws: Adapter = (token, fetchFn, timeoutMs = TIMEOUT_MS, now = new Date()) =>
  ask(timeoutMs, async (signal) => {
    const key = parseAwsKey(token);
    if (!key) return "unknown";
    const res = await fetchFn(`https://${STS_HOST}/`, {
      method: "POST",
      headers: { ...signSts(key, now), "User-Agent": "ghostgrant" },
      body: STS_BODY,
      signal,
    });
    const body = await res.text();
    if (res.status === 200 && body.includes("<GetCallerIdentityResult>")) return "alive";
    if (res.status === 403 && AWS_DEAD.has(/<Code>(\w+)<\/Code>/.exec(body)?.[1] ?? "")) return "dead";
    return "unknown";
  });

export const ADAPTERS: Partial<Record<Provider, Adapter>> = { github, slack, aws };
