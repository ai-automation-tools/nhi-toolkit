// The contract-test fake (ADR-002): a fetch that answers only the calls a test recorded, keeps
// every request it saw, and lists any it wasn't given, so a connector making an extra call, or
// asking for fields it shouldn't, fails its test.
import type { Fetch } from "../src/http.ts";

export interface Seen {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
}

/** `routes` maps "METHOD url" (full URL, query included) to the JSON body, or to a Response. */
export function recordingFetch(routes: Record<string, unknown>) {
  const seen: Seen[] = [];
  const unexpected: string[] = [];
  const fetch: Fetch = async (url, init) => {
    const method = init.method ?? "GET";
    const headers = Object.fromEntries(new Headers(init.headers).entries());
    seen.push({ method, url, headers, ...(typeof init.body === "string" && { body: init.body }) });
    const key = `${method} ${url}`;
    if (!(key in routes)) {
      unexpected.push(key);
      return new Response("not recorded", { status: 404 });
    }
    const r = routes[key];
    return r instanceof Response ? r : new Response(JSON.stringify(r), { status: 200, headers: { "content-type": "application/json" } });
  };
  return { fetch, seen, unexpected };
}
