// The only way a connector reaches the network (ADR-002): GET, plus the POSTs a connector lists
// as reads (token endpoints); https to allowlisted hosts only; never a path the connector denies
// (credential retrieval). A deadline per call, retry on 429 and 503 honouring Retry-After with
// jittered backoff, and errors that never carry a header.
import { InventoryError } from "@nhi-toolkit/core";

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface HttpPolicy {
  /** Exact host names this instance may call. */
  hosts: readonly string[];
  /** Full URLs (no query) a POST may go to because it reads, such as a token endpoint. */
  readPosts?: readonly string[];
  /** Paths that hand out credentials; refused whatever the method. */
  denyPaths: readonly RegExp[];
  /** Per call, in ms. */
  deadlineMs?: number;
}

export const DEADLINE_MS = 30_000;
export const MAX_TRIES = 5;
const BASE_DELAY_MS = 500;
const MAX_DELAY_MS = 30_000;

export class HttpError extends InventoryError {
  readonly status: number | null;
  constructor(message: string, status: number | null) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

export interface ClientDeps {
  fetch?: Fetch;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  now?: () => number;
}

/** How long to wait before try `n` (from 1): Retry-After when the server gave one, else jittered backoff. */
export function retryDelay(n: number, retryAfter: string | null, random: () => number, now: number): number {
  if (retryAfter) {
    const secs = Number(retryAfter);
    const ms = Number.isFinite(secs) ? secs * 1000 : Date.parse(retryAfter) - now;
    if (Number.isFinite(ms)) return Math.min(Math.max(ms, 0), MAX_DELAY_MS);
  }
  return Math.min(BASE_DELAY_MS * 2 ** (n - 1) * (0.5 + random()), MAX_DELAY_MS);
}

export class ReadOnlyClient {
  readonly calls: { method: string; url: string }[] = [];
  private readonly fetch: Fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private readonly now: () => number;
  private readonly policy: HttpPolicy;

  constructor(policy: HttpPolicy, deps: ClientDeps = {}) {
    this.policy = policy;
    this.fetch = deps.fetch ?? ((url, init) => globalThis.fetch(url, init));
    this.sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.random = deps.random ?? Math.random;
    this.now = deps.now ?? Date.now;
  }

  get(url: string, headers: Record<string, string> = {}): Promise<unknown> {
    return this.send("GET", url, headers);
  }

  /** A POST that reads: only to a URL the connector lists in readPosts. */
  post(url: string, body: string, headers: Record<string, string> = {}): Promise<unknown> {
    return this.send("POST", url, headers, body);
  }

  private check(method: string, url: string): URL {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      throw new HttpError(`refused: not a URL`, null);
    }
    const where = `${u.host}${u.pathname}`;
    if (u.protocol !== "https:") throw new HttpError(`refused ${method} ${where}: https only`, null);
    if (u.username || u.password) throw new HttpError(`refused ${method} ${where}: credentials in the URL`, null);
    if (!this.policy.hosts.includes(u.hostname)) throw new HttpError(`refused ${method} ${where}: host not allowed for this instance`, null);
    if (this.policy.denyPaths.some((re) => re.test(u.pathname))) throw new HttpError(`refused ${method} ${where}: a credential-retrieval path`, null);
    if (method === "POST" && !(this.policy.readPosts ?? []).includes(`${u.origin}${u.pathname}`)) {
      throw new HttpError(`refused POST ${where}: not a listed read`, null);
    }
    if (method !== "GET" && method !== "POST") throw new HttpError(`refused ${method} ${where}: read-only`, null);
    return u;
  }

  private async send(method: "GET" | "POST", url: string, headers: Record<string, string>, body?: string): Promise<unknown> {
    const u = this.check(method, url);
    const where = `${method} ${u.host}${u.pathname}`;
    for (let n = 1; ; n++) {
      this.calls.push({ method, url });
      let res: Response;
      try {
        res = await this.fetch(url, {
          method, headers, body, redirect: "error",
          signal: AbortSignal.timeout(this.policy.deadlineMs ?? DEADLINE_MS),
        });
      } catch (e) {
        // A fetch error names the cause, never the request's headers.
        const why = (e as Error).name === "TimeoutError" ? "timed out" : "failed to connect";
        throw new HttpError(`${where} ${why}`, null);
      }
      if ((res.status === 429 || res.status === 503) && n < MAX_TRIES) {
        await res.body?.cancel();
        await this.sleep(retryDelay(n, res.headers.get("retry-after"), this.random, this.now()));
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel();
        throw new HttpError(`${where} answered ${res.status}${n > 1 ? ` after ${n} tries` : ""}`, res.status);
      }
      const text = await res.text();
      try {
        return JSON.parse(text);
      } catch {
        throw new HttpError(`${where} answered with something that isn't JSON`, res.status);
      }
    }
  }
}
