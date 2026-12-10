// One Identity Safeguard for Privileged Passwords, live: the web API v4 pages core's safeguard
// mapper reads, pulled read-only with a `fields=` allowlist on every call (RetrievableAccounts
// returns the live ApiKey otherwise). Built from One Identity's public safeguard-ps module
// (github.com/OneIdentity/safeguard-ps) and fictional fixtures; doc-built until run against an
// appliance its user owns.
//
// Config: { "appliance": "spp.example.com", "accessToken": "cmd:<prints a Safeguard user token>" }
//     or: { "appliance": "…", "username": "inventory-reader", "password": "env:NHI_SPP_PASSWORD" }
// The second uses the rSTS resource-owner grant, off by default on an appliance; a certificate
// login through safeguard-ps (`Connect-Safeguard … -NoSessionVariable`) behind `cmd:` avoids it.
// Least privilege: the Auditor role reads all of this. A self-signed appliance certificate
// needs NODE_EXTRA_CA_CERTS; the client never turns verification off.
import { InventoryError, type InputFile } from "@nhi-toolkit/core";
import type { HttpPolicy, ReadOnlyClient } from "./http.ts";
import type { InstanceConfig, LiveSource } from "./live.ts";

const LIMIT = 100;
const MAX_PAGES = 1000;
export const ACCOUNT_FIELDS = "Id,Name,Description,Asset.Id,Asset.Name,DomainName,NetBiosName,DistinguishedName,ObjectSid,IsServiceAccount,HasPassword,HasSshKey,Disabled,Platform.DisplayName,TaskProperties.LastSuccessPasswordChangeDate,TaskProperties.LastSuccessPasswordCheckDate";
export const REGISTRATION_FIELDS = "Id,AppName,Description,Disabled,CertificateUserId,CertificateUser,CertificateUserThumbprint";
export const RETRIEVABLE_FIELDS = "AccountId,AccountName,Asset.Id,Asset.Name,DomainName,AccountType,AccountDisabled";

const applianceOf = (config: InstanceConfig) => {
  const a = config.appliance;
  if (typeof a !== "string" || !/^[A-Za-z0-9.-]+(:\d+)?$/.test(a)) throw new InventoryError("safeguard config: appliance (a host name) is required");
  return a;
};
const core = (appliance: string) => `https://${appliance}/service/core/v4`;
export const rstsUrl = (appliance: string) => `https://${appliance}/RSTS/oauth2/token`;
export const loginUrl = (appliance: string) => `${core(appliance)}/Token/LoginResponse`;

/** Every page of a v4 collection (`page` from 0, `limit`), until an empty page. */
async function collection(client: ReadOnlyClient, url: string, headers: Record<string, string>, name: string): Promise<InputFile[]> {
  const out: InputFile[] = [];
  for (let page = 0; ; page++) {
    if (page === MAX_PAGES) throw new InventoryError(`${name}: more than ${MAX_PAGES} pages`);
    const doc = await client.get(`${url}&page=${page}&limit=${LIMIT}`, headers);
    if (!Array.isArray(doc)) throw new InventoryError(`${name}: the appliance didn't answer with a list`);
    if (doc.length === 0) break;
    out.push({ name: `${name}-${page + 1}.json`, content: JSON.stringify(doc) });
  }
  return out.length ? out : [{ name: `${name}-1.json`, content: "[]" }];
}

async function login(client: ReadOnlyClient, appliance: string, config: InstanceConfig, secret: (ref: string) => Promise<string>): Promise<string> {
  if (config.accessToken !== undefined) return secret(String(config.accessToken));
  const sts = (await client.post(rstsUrl(appliance), JSON.stringify({
    grant_type: "password", username: String(config.username), password: await secret(String(config.password)),
    scope: `rsts:sts:primaryproviderid:${typeof config.provider === "string" ? config.provider.toLowerCase() : "local"}`,
  }), { "content-type": "application/json" })) as { access_token?: unknown };
  if (typeof sts.access_token !== "string") throw new InventoryError("safeguard: rSTS returned no access_token");
  const user = (await client.post(loginUrl(appliance), JSON.stringify({ StsAccessToken: sts.access_token }), { "content-type": "application/json" })) as { Status?: unknown; UserToken?: unknown };
  if (user.Status !== "Success" || typeof user.UserToken !== "string") throw new InventoryError("safeguard: the login exchange did not succeed");
  return user.UserToken;
}

export const safeguardLive: LiveSource = {
  policy(config): HttpPolicy {
    const appliance = applianceOf(config);
    if (config.accessToken === undefined && (typeof config.username !== "string" || config.password === undefined)) {
      throw new InventoryError("safeguard config: accessToken, or username and password, are required");
    }
    return {
      hosts: [appliance.replace(/:\d+$/, "")],
      readPosts: [rstsUrl(appliance), loginUrl(appliance)],
      // Credential retrieval: the A2A service, API keys, password and key check-out.
      denyPaths: [/\/service\/a2a\//i, /\/ApiKey/i, /\/Password/i, /\/SshKey/i, /CheckOut/i],
    };
  },

  async pull(client, config, secret) {
    const appliance = applianceOf(config);
    const h = { authorization: `Bearer ${await login(client, appliance, config, secret)}`, accept: "application/json" };
    const base = core(appliance);
    const pages = await collection(client, `${base}/AssetAccounts?fields=${ACCOUNT_FIELDS}`, h, "asset-accounts");
    const regs = await collection(client, `${base}/A2ARegistrations?fields=${REGISTRATION_FIELDS}`, h, "a2a-registrations");
    pages.push(...regs);
    for (const r of regs.flatMap((f) => JSON.parse(f.content) as { Id?: unknown }[])) {
      const id = String(r.Id);
      if (!/^[A-Za-z0-9-]+$/.test(id)) throw new InventoryError("safeguard: an A2A registration has an unexpected Id");
      pages.push(...await collection(client, `${base}/A2ARegistrations/${id}/RetrievableAccounts?fields=${RETRIEVABLE_FIELDS}`, h, `retrievable-accounts-${id}`));
    }
    return pages;
  },
};
