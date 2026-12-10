// Okta, live: the pages the docs site's export recipe saves (service apps, their scope grants and
// 90 days of System Log for them), plus API-token metadata, pulled read-only and paged by Link
// header. Built from Okta's public API reference (links in core's sources/okta.ts) and fictional
// fixtures; doc-built until run against an org its user owns.
//
// Config: { "domain": "acme.okta.com", "accessToken": "cmd:<prints an OAuth access token>" }
//     or: { "domain": "acme.okta.com", "apiToken": "env:NHI_OKTA_TOKEN" }   (an SSWS API token)
// Least privilege: an OAuth service app granted okta.clients.read, okta.appGrants.read,
// okta.logs.read, okta.apiTokens.read and okta.oauthIntegrations.read; or an API token made by a Read-Only Administrator.
// Without the System Log or the API-token list the sync goes on and says what it skipped.
// ponytail: no private_key_jwt or DPoP exchange here; a `cmd:` that prints a token covers it.
import { InventoryError, OKTA_WINDOW_DAYS, type InputFile } from "@nhi-toolkit/core";
import { optional, type HttpPolicy, type ReadOnlyClient } from "./http.ts";
import type { InstanceConfig, LiveSource } from "./live.ts";

const MAX_PAGES = 1000;
/** Service apps per System Log query, so the filter stays well inside a URL. */
export const LOG_CHUNK = 40;
const DAY = 86_400_000;

const domainOf = (config: InstanceConfig) => {
  const d = config.domain;
  if (typeof d !== "string" || !/^[A-Za-z0-9.-]+$/.test(d)) throw new InventoryError("okta config: domain (a host name such as acme.okta.com) is required");
  return d;
};

/** Seconds precision, as the recipe writes it. */
const stamp = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, "Z");

export function logsUrl(domain: string, apps: string[], now: Date): string {
  const since = stamp(new Date(now.getTime() - OKTA_WINDOW_DAYS * DAY));
  const filter = apps.map((id) => `actor.id eq "${id}"`).join(" or ");
  return `https://${domain}/api/v1/logs?since=${since}&until=${stamp(now)}&limit=1000&filter=${encodeURIComponent(filter)}`;
}

/** Every page of a list, following Link rel="next", as `<name>-<n>.json`; empty pages are dropped, as the recipe drops them. */
async function pages(client: ReadOnlyClient, url: string, headers: Record<string, string>, name: string): Promise<InputFile[]> {
  const out: InputFile[] = [];
  for (let next: string | null = url, n = 0; next; n++) {
    if (n === MAX_PAGES) throw new InventoryError(`${name}: more than ${MAX_PAGES} pages`);
    const res = await client.getLinked(next, headers);
    if (!Array.isArray(res.body)) throw new InventoryError(`${name}: Okta didn't answer with a list`);
    // A bounded System Log query can end on an empty page.
    if (res.body.length === 0) break;
    out.push({ name: `${name}-${out.length + 1}.json`, content: JSON.stringify(res.body) });
    next = res.next;
  }
  return out;
}

export const oktaLive: LiveSource = {
  policy(config): HttpPolicy {
    const domain = domainOf(config);
    if (config.accessToken === undefined && config.apiToken === undefined) throw new InventoryError("okta config: accessToken or apiToken is required");
    return {
      hosts: [domain],
      // Client secrets are read and rotated only here.
      denyPaths: [/\/credentials\/secrets/i, /\/lifecycle\/newSecret/i],
    };
  },

  async pull(client, config, secret, warn, now) {
    const domain = domainOf(config);
    const auth = config.accessToken !== undefined ? `Bearer ${await secret(String(config.accessToken))}` : `SSWS ${await secret(String(config.apiToken))}`;
    const h = { authorization: auth, accept: "application/json" };
    const base = `https://${domain}`;

    const clients = await pages(client, `${base}/oauth2/v1/clients?limit=200`, h, "clients");
    const out = [...clients];
    const apps = clients
      .flatMap((f) => JSON.parse(f.content) as Record<string, unknown>[])
      .filter((c) => c.application_type === "service")
      .map((c) => String(c.client_id));
    for (const id of apps) {
      if (!/^[A-Za-z0-9]+$/.test(id)) throw new InventoryError("okta: a service app has an unexpected client_id");
      out.push(...await pages(client, `${base}/api/v1/apps/${id}/grants`, h, `grants-${id}`));
    }
    // All or nothing: a log for some apps would read as no use by the rest.
    out.push(...await optional(warn, "Okta", "the System Log", "okta.logs.read", async () => {
      const logs: InputFile[] = [];
      for (let i = 0; i < apps.length; i += LOG_CHUNK) {
        logs.push(...await pages(client, logsUrl(domain, apps.slice(i, i + LOG_CHUNK), now), h, `system-log-${i / LOG_CHUNK + 1}`));
      }
      return logs;
    }));
    out.push(...await optional(warn, "Okta", "API tokens", "okta.apiTokens.read", () => pages(client, `${base}/api/v1/api-tokens`, h, "api-tokens")));
    out.push(...await optional(warn, "Okta", "API service integrations", "okta.oauthIntegrations.read", () => pages(client, `${base}/integrations/api/v1/api-services?limit=200`, h, "api-services")));
    return out;
  },
};
