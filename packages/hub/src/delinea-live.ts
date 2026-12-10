// Delinea Secret Server, live: the pages core's delinea mapper reads, pulled read-only through the
// REST API. Built from Delinea's Secret Server OpenAPI spec 11.7.2 and its REST docs (read
// 2026-12-10) with fictional fixtures; doc-built until run against a Secret Server its user owns.
//
// Config: { "url": "https://contoso.secretservercloud.com", "username": "nhi-reader", "password": "env:NHI_SS_PASSWORD" }
//     or: { "url": "https://ss.contoso.example/SecretServer", "accessToken": "cmd:<prints a token>" }
// The account is an application account. Secret Server has no permission that shows a secret's
// metadata without its password: List shows a secret in search, and View shows its values too.
// So the pull stays on the secret search and the permissions list, and every path under one
// secret (the full secret, its fields, check-out, launchers), exports, reports and one-time
// passwords are refused before a request is sent.
import { InventoryError, type InputFile } from "@nhi-toolkit/core";
import { optional, type HttpPolicy, type ReadOnlyClient } from "./http.ts";
import type { InstanceConfig, LiveSource } from "./live.ts";

export const TAKE = 500;
const MAX_PAGES = 2000;

function base(config: InstanceConfig): { url: string; host: string } {
  let u: URL;
  try { u = new URL(String(config.url)); } catch { throw new InventoryError("delinea config: url (the Secret Server address) is required"); }
  if (u.protocol !== "https:" || u.search || u.username || u.password) throw new InventoryError("delinea config: url is an https address with no query or credentials");
  return { url: `${u.origin}${u.pathname.replace(/\/+$/, "")}`, host: u.hostname };
}
export const tokenUrl = (config: InstanceConfig) => `${base(config).url}/oauth2/token`;

async function token(client: ReadOnlyClient, config: InstanceConfig, secret: (ref: string) => Promise<string>): Promise<string> {
  if (config.accessToken !== undefined) return secret(String(config.accessToken));
  const body = new URLSearchParams({ grant_type: "password", username: String(config.username), password: await secret(String(config.password)) });
  const r = (await client.post(tokenUrl(config), body.toString(), { "content-type": "application/x-www-form-urlencoded" })) as { access_token?: unknown };
  if (typeof r.access_token !== "string") throw new InventoryError("delinea: the token endpoint returned no access_token");
  return r.access_token;
}

type Row = Record<string, unknown>;
/** Fields that never leave the pull: exposed template values and who has a secret checked out. */
const DROP = new Set(["extendedFields", "checkOutUserName", "checkOutUserId"]);

export const delineaLive: LiveSource = {
  policy(config): HttpPolicy {
    const b = base(config);
    if (config.accessToken === undefined && (typeof config.username !== "string" || config.password === undefined)) {
      throw new InventoryError("delinea config: accessToken, or username and password, are required");
    }
    return {
      hosts: [b.host],
      readPosts: [tokenUrl(config)],
      denyPaths: [
        /\/api\/v\d+\/secrets\/[^/?]/i, // anything under one secret: values, fields, settings, check-out
        /\/(export|reports|launchers|one-time-password-code|remote-password-changing|discovery|secret-extensions|bulk-secret-operations)(\/|\?|$)/i,
        /\/(rdpproxy|sshproxy|sshterminal)/i,
      ],
    };
  },

  async pull(client, config, secret, warn) {
    const api = `${base(config).url}/api`;
    const h = { authorization: `Bearer ${await token(client, config, secret)}`, accept: "application/json" };
    const out: InputFile[] = [];
    const own: string[] = [];
    for (let n = 1, skip = 0; ; n++, skip += TAKE) {
      if (n > MAX_PAGES) throw new InventoryError(`delinea: more than ${MAX_PAGES} secret pages`);
      const doc = (await client.get(`${api}/v2/secrets?take=${TAKE}&skip=${skip}`, h)) as Row;
      if (!Array.isArray(doc?.records)) throw new InventoryError("delinea: the secret search didn't answer with records");
      const records = (doc.records as Row[]).map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !DROP.has(k))));
      if (records.length) out.push({ name: `secrets-${n}.json`, content: JSON.stringify({ records, hasNext: doc.hasNext }) });
      own.push(...records.filter((r) => r.inheritsPermissions !== true).map((r) => String(r.id)));
      if (doc.hasNext !== true || records.length === 0) break;
    }
    out.push(...await optional(warn, "Delinea", "secret owners", "View on the secrets", async () => {
      const pages: InputFile[] = [];
      for (const id of own) {
        if (!/^\d+$/.test(id)) throw new InventoryError("delinea: a secret id that isn't one");
        const doc = (await client.get(`${api}/v1/secret-permissions?filter.secretId=${id}&take=100`, h)) as Row;
        // Owners only, by name; group grants and ids aren't kept.
        const records = (Array.isArray(doc?.records) ? (doc.records as Row[]) : [])
          .filter((p) => p.secretAccessRoleName === "Owner" && p.userName)
          .map((p) => ({ secretId: p.secretId, userName: p.userName, knownAs: p.knownAs, secretAccessRoleName: p.secretAccessRoleName }));
        if (records.length) pages.push({ name: `secret-permissions-${id}.json`, content: JSON.stringify({ records }) });
      }
      return pages;
    }));
    return out;
  },
};
