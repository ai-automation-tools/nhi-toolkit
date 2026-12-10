// Google Workspace, live: the pages core's google-workspace mapper reads, pulled read-only from the
// Admin SDK. Built from developers.google.com/workspace/admin (Directory API users, tokens, asps;
// Reports API token activity; read 2026-12-10) with fictional fixtures; doc-built until run
// against a domain its user owns.
//
// Config: { "accessToken": "cmd:<prints a token>", "customer": "my_customer" }
// The token is for an admin (or a service account with domain-wide delegation acting as one)
// with admin.directory.user.readonly, admin.directory.user.security and, for last use,
// admin.reports.audit.readonly. admin.directory.user.security has no read-only form and also
// reaches users' backup codes, so verificationCodes is refused here and nothing but GET is sent.
// Only user ids are read from the user list; people's records never reach a page.
// ponytail: two calls per user (tokens, asps); a domain of thousands is thousands of calls, within
// the Directory API's per-minute quota only with the client's 429 back-off.
import { InventoryError, type InputFile } from "@nhi-toolkit/core";
import { optional, type HttpPolicy, type ReadOnlyClient } from "./http.ts";
import type { InstanceConfig, LiveSource } from "./live.ts";

const API = "https://admin.googleapis.com";
const MAX_PAGES = 1000;
const CUSTOMER = /^(my_customer|C[0-9a-z]+)$/;
/** Reports keep token activity about six months; ask for all of it. */
const ACTIVITY_DAYS = 180;

const customer = (config: InstanceConfig) => {
  const c = config.customer ?? "my_customer";
  if (typeof c !== "string" || !CUSTOMER.test(c)) throw new InventoryError("google-workspace config: customer is my_customer or a customer id (C…)");
  return c;
};

type Doc = Record<string, unknown>;
async function pages(client: ReadOnlyClient, url: string, h: Record<string, string>): Promise<Doc[]> {
  const out: Doc[] = [];
  let token = "";
  for (let n = 1; ; n++) {
    if (n > MAX_PAGES) throw new InventoryError(`google-workspace: more than ${MAX_PAGES} pages`);
    const doc = (await client.get(token ? `${url}&pageToken=${encodeURIComponent(token)}` : url, h)) as Doc;
    out.push(doc);
    const next = typeof doc?.nextPageToken === "string" ? doc.nextPageToken : "";
    if (!next || next === token) return out;
    token = next;
  }
}
const kept = (name: string, doc: Doc, items: unknown[]): InputFile[] =>
  items.length ? [{ name, content: JSON.stringify({ kind: doc.kind, items }) }] : [];
const list = (doc: Doc) => (Array.isArray(doc?.items) ? (doc.items as Doc[]) : []);

export const workspaceLive: LiveSource = {
  policy(config): HttpPolicy {
    customer(config);
    if (config.accessToken === undefined) throw new InventoryError("google-workspace config: accessToken (a reference to a command that prints a token) is required");
    return { hosts: ["admin.googleapis.com"], denyPaths: [/\/verificationCodes/i] };
  },

  async pull(client, config, secret, warn, now) {
    const h = { authorization: `Bearer ${await secret(String(config.accessToken))}`, accept: "application/json" };
    const out: InputFile[] = [];
    const users = (await pages(client, `${API}/admin/directory/v1/users?customer=${customer(config)}&maxResults=500&fields=users(id),nextPageToken`, h))
      .flatMap((d) => (Array.isArray(d.users) ? (d.users as Doc[]) : []).map((u) => String(u.id)));
    for (const [i, id] of users.entries()) {
      if (!/^\d+$/.test(id)) throw new InventoryError("google-workspace: a user id that isn't one");
      const tokens = (await client.get(`${API}/admin/directory/v1/users/${id}/tokens`, h)) as Doc;
      out.push(...kept(`tokens-${i + 1}.json`, tokens, list(tokens)));
      const asps = (await client.get(`${API}/admin/directory/v1/users/${id}/asps`, h)) as Doc;
      out.push(...kept(`asps-${i + 1}.json`, asps, list(asps)));
    }
    const since = new Date(now.getTime() - ACTIVITY_DAYS * 86_400_000).toISOString();
    out.push(...await optional(warn, "Google Workspace", "token activity", "admin.reports.audit.readonly", async () =>
      (await pages(client, `${API}/admin/reports/v1/activity/users/all/applications/token?eventName=activity&maxResults=1000&startTime=${since}`, h)).flatMap((d, n) => {
        // Only the time and the calling client are kept: who acted, and on what, never leave the pull.
        const items = list(d).map((e) => ({
          id: { time: (e.id as Doc | undefined)?.time },
          events: (Array.isArray(e.events) ? (e.events as Doc[]) : []).map((ev) => ({
            name: ev.name,
            parameters: (Array.isArray(ev.parameters) ? (ev.parameters as Doc[]) : []).filter((p) => p.name === "client_id").map((p) => ({ name: p.name, value: p.value })),
          })),
        }));
        return kept(`token-activity-${n + 1}.json`, { kind: "admin#reports#activities" }, items);
      })));
    return out;
  },
};
