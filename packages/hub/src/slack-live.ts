// Slack, live: the pages core's slack mapper reads, pulled read-only from the Web API. Built from
// docs.slack.dev/reference (users.list, team.integrationLogs; read 2026-12-10) with fictional
// fixtures; doc-built until run against a workspace its user owns.
//
// Config: { "token": "env:NHI_SLACK_TOKEN" }
// A user token from an admin, with users:read and, for the install log, admin. Slack accepts GET
// for write methods too, so only users.list and team.integrationLogs may be called at all.
// Slack answers an error as 200 with ok:false; a missing scope or a plan without the log counts
// as a refusal, so the sync goes on without the log and says so.
// ponytail: one workspace; an Enterprise org's apps (admin.apps.approved.list) and its audit log
// aren't read.
import { InventoryError, type InputFile } from "@nhi-toolkit/core";
import { HttpError, optional, type HttpPolicy, type ReadOnlyClient } from "./http.ts";
import type { LiveSource } from "./live.ts";

const API = "https://slack.com/api";
const MAX_PAGES = 1000;
const REFUSED = new Set(["missing_scope", "not_allowed_token_type", "paid_only", "not_authorized", "no_permission", "access_denied", "team_access_not_granted"]);

type Doc = Record<string, unknown>;
async function call(client: ReadOnlyClient, url: string, h: Record<string, string>): Promise<Doc> {
  const doc = (await client.get(url, h)) as Doc;
  if (doc?.ok === true) return doc;
  const error = String(doc?.error ?? "unknown_error");
  throw REFUSED.has(error) ? new HttpError(`slack: ${error}`, 403) : new InventoryError(`slack: ${error}`);
}

export const slackLive: LiveSource = {
  policy(config): HttpPolicy {
    if (config.token === undefined) throw new InventoryError("slack config: token (a reference to an admin's user token) is required");
    return { hosts: ["slack.com"], denyPaths: [/\/api\/(?!(users\.list|team\.integrationLogs)(\?|$))/i] };
  },

  async pull(client, config, secret, warn) {
    const h = { authorization: `Bearer ${await secret(String(config.token))}`, accept: "application/json" };
    const out: InputFile[] = [];
    let cursor = "";
    for (let n = 1; ; n++) {
      if (n > MAX_PAGES) throw new InventoryError(`slack: more than ${MAX_PAGES} users.list pages`);
      const doc = await call(client, `${API}/users.list?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, h);
      // Bots only, and only what names them: people never reach a page.
      const bots = (Array.isArray(doc.members) ? (doc.members as Doc[]) : []).filter((m) => m.is_bot === true).map((m) => {
        const p = (m.profile ?? {}) as Doc;
        return { id: m.id, name: m.name, real_name: m.real_name, deleted: m.deleted, is_bot: true, updated: m.updated, profile: { real_name: p.real_name, bot_id: p.bot_id, api_app_id: p.api_app_id } };
      });
      if (bots.length) out.push({ name: `users-${n}.json`, content: JSON.stringify({ ok: true, members: bots }) });
      const next = String(((doc.response_metadata ?? {}) as Doc).next_cursor ?? "");
      if (!next || next === cursor) break;
      cursor = next;
    }
    out.push(...await optional(warn, "Slack", "the install log", "the admin scope, on a paid plan", async () => {
      const pages: InputFile[] = [];
      for (let page = 1; ; page++) {
        if (page > MAX_PAGES) throw new InventoryError(`slack: more than ${MAX_PAGES} integration log pages`);
        const doc = await call(client, `${API}/team.integrationLogs?count=100&page=${page}`, h);
        // Channels and free-text reasons aren't kept.
        const logs = (Array.isArray(doc.logs) ? (doc.logs as Doc[]) : []).map((l) => Object.fromEntries(Object.entries(l).filter(([k]) => k !== "channel" && k !== "reason")));
        if (logs.length) pages.push({ name: `integration-logs-${page}.json`, content: JSON.stringify({ ok: true, logs }) });
        if (page >= Number(((doc.paging ?? {}) as Doc).pages ?? 1)) return pages;
      }
    }));
    return out;
  },
};
