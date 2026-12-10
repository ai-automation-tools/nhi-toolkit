// BeyondTrust Password Safe, live: the pages core's beyondtrust mapper reads, pulled read-only
// through the public API v3. Built from docs.beyondtrust.com/bips/reference (read 2026-12-10)
// with fictional fixtures; doc-built until run against an instance its user owns.
//
// Config: { "host": "pws.contoso.example", "clientId": "…", "clientSecret": "env:NHI_BT_SECRET" }
//     or: { "host": "…", "accessToken": "cmd:<prints a token>" }
// The client is an Application user tied to an API Access Policy registration, in a group with
// Password Safe System Management (Read) and Account Management (Read), nothing more. The bearer
// token goes on every call; no session (SignAppIn) is opened.
import { InventoryError, type InputFile } from "@nhi-toolkit/core";
import type { HttpPolicy, ReadOnlyClient } from "./http.ts";
import type { InstanceConfig, LiveSource } from "./live.ts";

export const LIMIT = 1000;
const MAX_PAGES = 1000;
const HOST = /^[A-Za-z0-9.-]+(:\d+)?$/;

function base(config: InstanceConfig): { url: string; host: string } {
  if (typeof config.host !== "string" || !HOST.test(config.host)) throw new InventoryError("beyondtrust config: host (the Password Safe host name) is required");
  return { url: `https://${config.host}/BeyondTrust/api/public/v3`, host: config.host.replace(/:\d+$/, "") };
}
export const tokenUrl = (config: InstanceConfig) => `${base(config).url}/Auth/connect/token`;

async function token(client: ReadOnlyClient, config: InstanceConfig, secret: (ref: string) => Promise<string>): Promise<string> {
  if (config.accessToken !== undefined) return secret(String(config.accessToken));
  const body = new URLSearchParams({ grant_type: "client_credentials", client_id: String(config.clientId), client_secret: await secret(String(config.clientSecret)) });
  const r = (await client.post(tokenUrl(config), body.toString(), { "content-type": "application/x-www-form-urlencoded" })) as { access_token?: unknown };
  if (typeof r.access_token !== "string") throw new InventoryError("beyondtrust: the token endpoint returned no access_token");
  return r.access_token;
}

export const beyondtrustLive: LiveSource = {
  policy(config): HttpPolicy {
    const b = base(config);
    if (config.accessToken === undefined && (typeof config.clientId !== "string" || config.clientSecret === undefined)) {
      throw new InventoryError("beyondtrust config: accessToken, or clientId and clientSecret, are required");
    }
    return {
      hosts: [b.host],
      readPosts: [tokenUrl(config)],
      // Credential retrieval, requests, sessions and password changes.
      denyPaths: [/\/Credentials(\/|$)/i, /\/(Requests|Sessions|Aliases)(\/|$)/i, /\/Change(\/|$)/i, /\/Test(\/|$)/i],
    };
  },

  async pull(client, config, secret) {
    const api = base(config).url;
    const h = { authorization: `Bearer ${await token(client, config, secret)}`, accept: "application/json" };
    const out: InputFile[] = [];
    const ids: string[] = [];
    for (let n = 1, offset = 0; ; n++, offset += LIMIT) {
      if (n > MAX_PAGES) throw new InventoryError(`beyondtrust: more than ${MAX_PAGES} ManagedSystems pages`);
      // With limit the answer is { TotalCount, Data }; without it a bare array.
      const doc = (await client.get(`${api}/ManagedSystems?limit=${LIMIT}&offset=${offset}`, h)) as { Data?: unknown; TotalCount?: unknown };
      if (!Array.isArray(doc?.Data)) throw new InventoryError("beyondtrust: ManagedSystems didn't answer with { TotalCount, Data }");
      out.push({ name: `managed-systems-${n}.json`, content: JSON.stringify(doc) });
      ids.push(...(doc.Data as { ManagedSystemID?: unknown }[]).map((s) => String(s.ManagedSystemID)));
      if (doc.Data.length < LIMIT || offset + LIMIT >= Number(doc.TotalCount)) break;
    }
    for (const id of ids) {
      if (!/^\d+$/.test(id)) throw new InventoryError("beyondtrust: a ManagedSystemID that isn't one");
      // Unpaged: a system's accounts come back in one answer.
      const accounts = await client.get(`${api}/ManagedSystems/${id}/ManagedAccounts`, h);
      if (!Array.isArray(accounts)) throw new InventoryError("beyondtrust: ManagedAccounts didn't answer with an array");
      // Free text and notification addresses never leave the pull.
      const kept = accounts.map((a) => Object.fromEntries(Object.entries(a as object).filter(([k]) => k !== "Description" && k !== "ReleaseNotificationEmail")));
      if (kept.length) out.push({ name: `managed-accounts-${id}.json`, content: JSON.stringify(kept) });
    }
    return out;
  },
};
