// SailPoint Identity Security Cloud, live: the v2025 pages core's sailpoint mapper reads, pulled
// read-only. Built from SailPoint's public OpenAPI specs (github.com/sailpoint-oss/api-specs,
// idn/v2025, read 2026-12-10) and developer.sailpoint.com/docs/api/authentication, with
// fictional fixtures; doc-built until run against a tenant its user owns.
//
// Config: { "tenant": "contoso", "clientId": "…", "clientSecret": "env:NHI_ISC_SECRET" }
//     or: { "tenant": "contoso", "accessToken": "cmd:<prints a token>" }
// The client is a personal access token (client credentials) with idn:accounts:read, plus
// idn:identity:read for the owners' status (skipped with a note without it). Its user needs a
// level that may list accounts (ORG_ADMIN, SOURCE_ADMIN, SOURCE_SUBADMIN or HELPDESK).
//
// The accounts list can't be filtered on isMachine (the spec's filter list doesn't offer it), so
// every account is read and the people are dropped here, before a page is kept. Accounts ISC
// recommends as machine or agent (`recommendation.type`) are kept too, as unclassified NHIs.
import { InventoryError, type InputFile } from "@nhi-toolkit/core";
import { optional, type HttpPolicy, type ReadOnlyClient } from "./http.ts";
import type { InstanceConfig, LiveSource } from "./live.ts";

export const LIMIT = 250; // the API's maximum
const MAX_PAGES = 2000;
const OWNERS_PER_CALL = 50;
const NAME = /^[A-Za-z0-9-]+$/;
const ID = /^[A-Za-z0-9-]+$/;

function host(config: InstanceConfig) {
  if (typeof config.tenant !== "string" || !NAME.test(config.tenant)) throw new InventoryError("sailpoint config: tenant (the name before .api.identitynow.com) is required");
  return `${config.tenant}.api.identitynow.com`;
}
export const tokenUrl = (config: InstanceConfig) => `https://${host(config)}/oauth/token`;
export const apiUrl = (config: InstanceConfig) => `https://${host(config)}/v2025`;

async function token(client: ReadOnlyClient, config: InstanceConfig, secret: (ref: string) => Promise<string>): Promise<string> {
  if (config.accessToken !== undefined) return secret(String(config.accessToken));
  const body = new URLSearchParams({ grant_type: "client_credentials", client_id: String(config.clientId), client_secret: await secret(String(config.clientSecret)) });
  const r = (await client.post(tokenUrl(config), body.toString(), { "content-type": "application/x-www-form-urlencoded" })) as { access_token?: unknown };
  if (typeof r.access_token !== "string") throw new InventoryError("sailpoint: the token endpoint returned no access_token");
  return r.access_token;
}

type Row = Record<string, unknown>;

/** Every page of a list at `url` (which may already have a query), offset by offset. */
async function list(client: ReadOnlyClient, url: string, h: Record<string, string>, what: string): Promise<Row[][]> {
  const pages: Row[][] = [];
  for (let offset = 0, n = 1; ; offset += LIMIT, n++) {
    if (n > MAX_PAGES) throw new InventoryError(`sailpoint: more than ${MAX_PAGES} ${what} pages`);
    const page = await client.get(`${url}${url.includes("?") ? "&" : "?"}limit=${LIMIT}&offset=${offset}`, h);
    if (!Array.isArray(page)) throw new InventoryError(`sailpoint: the ${what} list didn't answer with an array`);
    pages.push(page as Row[]);
    if (page.length < LIMIT) return pages;
  }
}

const file = (name: string, rows: Row[]): InputFile => ({ name, content: JSON.stringify(rows) });

export const sailpointLive: LiveSource = {
  policy(config): HttpPolicy {
    const h = host(config);
    if (config.accessToken === undefined && (typeof config.clientId !== "string" || config.clientSecret === undefined)) {
      throw new InventoryError("sailpoint config: accessToken, or clientId and clientSecret, are required");
    }
    return { hosts: [h], readPosts: [tokenUrl(config)], denyPaths: [/\/(password|secret|personal-access-token|oauth-client)/i] };
  },

  async pull(client, config, secret, warn) {
    const h = { authorization: `Bearer ${await token(client, config, secret)}`, accept: "application/json" };
    const api = apiUrl(config);
    const out: InputFile[] = [];

    const machines = (await list(client, `${api}/accounts?sorters=id`, h, "accounts")).map((p) => p.filter((a) => a.isMachine === true || ["MACHINE", "AGENT"].includes(String((a.recommendation as Row | undefined)?.type))));
    machines.forEach((p, i) => p.length && out.push(file(`accounts-${i + 1}.json`, p)));
    const accounts = machines.flat();

    for (const a of accounts.filter((a) => a.hasEntitlements === true)) {
      const id = String(a.id);
      if (!ID.test(id)) throw new InventoryError("sailpoint: an account id that isn't letters and digits");
      const pages = await list(client, `${api}/accounts/${id}/entitlements`, h, "entitlements");
      pages.forEach((p, i) => p.length && out.push(file(`entitlements-${id}-${i + 1}.json`, p)));
    }

    const ownerIds = [...new Set(accounts.map((a) => (a.ownerIdentity as Row | undefined)?.id).filter((v): v is string => typeof v === "string"))];
    if (ownerIds.some((id) => !ID.test(id))) throw new InventoryError("sailpoint: an owner id that isn't letters and digits");
    out.push(...await optional(warn, "ISC", "owner status", "idn:identity:read", async () => {
      const files: InputFile[] = [];
      for (let i = 0; i < ownerIds.length; i += OWNERS_PER_CALL) {
        const filter = encodeURIComponent(`id in (${ownerIds.slice(i, i + OWNERS_PER_CALL).map((id) => `"${id}"`).join(",")})`);
        const pages = await list(client, `${api}/identities?defaultFilter=NONE&filters=${filter}`, h, "identities");
        pages.forEach((p, j) => p.length && files.push(file(`owners-${i / OWNERS_PER_CALL + 1}-${j + 1}.json`, p)));
      }
      return files;
    }));
    return out;
  },
};
