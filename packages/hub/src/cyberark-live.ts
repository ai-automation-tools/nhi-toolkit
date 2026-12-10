// CyberArk Privilege Cloud, live: the Gen 2 Accounts list pages core's cyberark mapper reads,
// pulled read-only. Built from CyberArk's public API docs (api-docs.cyberark.com/create-api-token)
// and ark-sdk-python (github.com/cyberark/ark-sdk-python, read 2026-12-10) with fictional
// fixtures; doc-built until run against a tenant its user owns.
//
// Config: { "identityTenant": "abc1234", "subdomain": "contoso",
//           "clientId": "nhi-reader@cyberark.cloud.1234", "clientSecret": "env:NHI_CYBERARK_SECRET" }
//     or: { "identityTenant": "…", "subdomain": "…", "accessToken": "cmd:<prints a platform token>" }
// The service user is an OAuth confidential client. Least privilege: List accounts on each Safe
// to inventory, and nothing else; never Use or Retrieve accounts.
import { InventoryError, type InputFile } from "@nhi-toolkit/core";
import type { HttpPolicy, ReadOnlyClient } from "./http.ts";
import type { InstanceConfig, LiveSource } from "./live.ts";

export const LIMIT = 1000;
const MAX_PAGES = 1000;
const NAME = /^[A-Za-z0-9-]+$/;

function hosts(config: InstanceConfig) {
  const { identityTenant: t, subdomain: s } = config;
  if (typeof t !== "string" || !NAME.test(t)) throw new InventoryError("cyberark config: identityTenant (the id before .id.cyberark.cloud) is required");
  if (typeof s !== "string" || !NAME.test(s)) throw new InventoryError("cyberark config: subdomain (the name before .privilegecloud.cyberark.cloud) is required");
  return { identity: `${t}.id.cyberark.cloud`, vault: `${s}.privilegecloud.cyberark.cloud` };
}
export const tokenUrl = (config: InstanceConfig) => `https://${hosts(config).identity}/oauth2/platformtoken`;
export const accountsUrl = (config: InstanceConfig) => `https://${hosts(config).vault}/PasswordVault/API/Accounts`;

async function token(client: ReadOnlyClient, config: InstanceConfig, secret: (ref: string) => Promise<string>): Promise<string> {
  if (config.accessToken !== undefined) return secret(String(config.accessToken));
  const body = new URLSearchParams({ grant_type: "client_credentials", client_id: String(config.clientId), client_secret: await secret(String(config.clientSecret)) });
  const r = (await client.post(tokenUrl(config), body.toString(), { "content-type": "application/x-www-form-urlencoded" })) as { access_token?: unknown };
  if (typeof r.access_token !== "string") throw new InventoryError("cyberark: the platform token endpoint returned no access_token");
  return r.access_token;
}

export const cyberarkLive: LiveSource = {
  policy(config): HttpPolicy {
    const h = hosts(config);
    if (config.accessToken === undefined && (typeof config.clientId !== "string" || config.clientSecret === undefined)) {
      throw new InventoryError("cyberark config: accessToken, or clientId and clientSecret, are required");
    }
    return {
      hosts: [h.identity, h.vault],
      readPosts: [tokenUrl(config)],
      // Secret retrieval, versions and rotation actions, and check-in/out.
      // Whole segments: every path starts /PasswordVault/.
      denyPaths: [/\/Accounts\/[^/]+\/(Password|Secret|CheckIn|CheckOut|Unlock|Verify|Change|Reconcile|SetNextPassword)(\/|$)/i, /\/(Password|Secret)s?\//i],
    };
  },

  async pull(client, config, secret) {
    const h = { authorization: `Bearer ${await token(client, config, secret)}`, accept: "application/json" };
    const base = accountsUrl(config);
    const out: InputFile[] = [];
    // nextLink is relative ("api/Accounts?offset=…"): keep its query, on our own base URL, as the SDK does.
    let query = `?offset=0&limit=${LIMIT}`;
    for (let n = 1; ; n++) {
      if (n > MAX_PAGES) throw new InventoryError(`cyberark: more than ${MAX_PAGES} Accounts pages`);
      const doc = (await client.get(`${base}${query}`, h)) as { value?: unknown; nextLink?: unknown };
      if (!Array.isArray(doc?.value)) throw new InventoryError("cyberark: the Accounts list didn't answer with { value: [...] }");
      out.push({ name: `accounts-${n}.json`, content: JSON.stringify(doc) });
      if (typeof doc.nextLink !== "string" || !doc.nextLink) break;
      const next = new URL(doc.nextLink, "https://x/").search;
      if (!next || next === query) throw new InventoryError("cyberark: a nextLink without a new query");
      query = next;
    }
    return out;
  },
};
