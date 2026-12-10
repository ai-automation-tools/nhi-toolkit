// Salesforce, live: the SOQL pages core's salesforce mapper reads, pulled read-only through the
// REST query resource. Built from Salesforce's REST API guide and Object Reference (read
// 2026-12-10) with fictional fixtures; doc-built until run against an org its user owns.
//
// Config: { "instance": "https://contoso.my.salesforce.com", "clientId": "3MVG9...", "clientSecret": "env:NHI_SF_SECRET" }
//     or: { "instance": "https://contoso.my.salesforce.com", "accessToken": "cmd:sf org display --json | ..." }
// clientId/clientSecret use the client credentials flow of an External Client App or connected
// app whose run-as user is API Only. That user needs View Setup and Configuration (permission
// sets, connected apps); OauthToken shows every user's tokens only with Customize Application,
// so that part is optional. Only the token endpoint and the query resource may be called, and
// the queries are fixed here: none selects a token value.
import { InventoryError, type InputFile } from "@nhi-toolkit/core";
import { HttpError, optional, type HttpPolicy, type ReadOnlyClient } from "./http.ts";
import type { InstanceConfig, LiveSource } from "./live.ts";

export const API_VERSION = "v62.0";
const MAX_PAGES = 500;
const ID = /^[A-Za-z0-9]{15,18}$/;
const CHUNK = 100;

const FLAGS = ["ApiUserOnly", "ModifyAllData", "ViewAllData", "AuthorApex", "ManageUsers", "CustomizeApplication", "ModifyMetadata", "ManageProfilesPermissionsets", "AssignPermissionSets"];
const USER = `SELECT Id, Username, Name, IsActive, CreatedDate, LastLoginDate, UserType, Manager.Name, Profile.Name, ${FLAGS.map((f) => `Profile.Permissions${f}`).join(", ")}, Profile.UserLicense.MasterLabel FROM User`;
export const QUERIES = {
  usersByProfile: `${USER} WHERE Profile.PermissionsApiUserOnly = true`,
  usersByLicense: `${USER} WHERE Profile.UserLicense.MasterLabel = 'Salesforce Integration'`,
  usersByPermissionSet: `${USER} WHERE Id IN (SELECT AssigneeId FROM PermissionSetAssignment WHERE PermissionSet.PermissionsApiUserOnly = true)`,
  assignments: (ids: string[]) => `SELECT AssigneeId, PermissionSetId, ExpirationDate, PermissionSet.Name, PermissionSet.IsOwnedByProfile, ${FLAGS.map((f) => `PermissionSet.Permissions${f}`).join(", ")} FROM PermissionSetAssignment WHERE PermissionSet.IsOwnedByProfile = false AND AssigneeId IN (${ids.map((i) => `'${i}'`).join(",")})`,
  connectedApps: "SELECT Id, Name, CreatedDate, OptionsAllowAdminApprovedUsersOnly FROM ConnectedApplication",
  // ponytail: OauthToken stops at 2,500 rows; the 2,000 most recently used cover each app's last use
  // unless an app's every token is older. Per-user queries are the upgrade.
  oauthTokens: "SELECT AppName, UserId, LastUsedDate, UseCount, CreatedDate FROM OauthToken ORDER BY LastUsedDate DESC NULLS LAST LIMIT 2000",
};

function base(config: InstanceConfig): URL {
  let u: URL;
  try { u = new URL(String(config.instance)); } catch { throw new InventoryError("salesforce config: instance (https://<domain>.my.salesforce.com) is required"); }
  if (u.protocol !== "https:" || !/\.salesforce\.com$/i.test(u.hostname) || /^(login|test)\.salesforce\.com$/i.test(u.hostname) || (u.pathname !== "/" && u.pathname !== "")) {
    throw new InventoryError("salesforce config: instance is the org's My Domain, https://<domain>.my.salesforce.com");
  }
  return u;
}
export const tokenUrl = (config: InstanceConfig) => `${base(config).origin}/services/oauth2/token`;

async function token(client: ReadOnlyClient, config: InstanceConfig, secret: (ref: string) => Promise<string>): Promise<string> {
  if (config.accessToken !== undefined) return secret(String(config.accessToken));
  const body = new URLSearchParams({ grant_type: "client_credentials", client_id: String(config.clientId), client_secret: await secret(String(config.clientSecret)) });
  const r = (await client.post(tokenUrl(config), body.toString(), { "content-type": "application/x-www-form-urlencoded" })) as { access_token?: unknown };
  if (typeof r.access_token !== "string") throw new InventoryError("salesforce: the token endpoint returned no access_token");
  return r.access_token;
}

type Doc = { done?: unknown; records?: unknown; nextRecordsUrl?: unknown };
/** A SOQL query, page by page; each page keeps only the record type from `attributes`. */
async function query(client: ReadOnlyClient, origin: string, soql: string, h: Record<string, string>): Promise<Doc[]> {
  const pages: Doc[] = [];
  let url = `${origin}/services/data/${API_VERSION}/query?q=${encodeURIComponent(soql)}`;
  for (let n = 1; ; n++) {
    if (n > MAX_PAGES) throw new InventoryError(`salesforce: more than ${MAX_PAGES} pages for one query`);
    const doc = (await client.get(url, h)) as Doc;
    if (!Array.isArray(doc?.records)) throw new InventoryError("salesforce: a query didn't answer with records");
    const strip = (r: unknown): unknown => (r && typeof r === "object" && !Array.isArray(r)
      ? Object.fromEntries(Object.entries(r).map(([k, v]) => [k, k === "attributes" ? { type: (v as { type?: unknown })?.type } : strip(v)]))
      : r);
    pages.push({ done: true, records: (doc.records as unknown[]).map(strip) });
    if (doc.done !== false || typeof doc.nextRecordsUrl !== "string") return pages;
    if (!/^\/services\/data\/v\d+\.\d+\/query\/[A-Za-z0-9-]+$/.test(doc.nextRecordsUrl)) throw new InventoryError("salesforce: an unexpected nextRecordsUrl");
    url = `${origin}${doc.nextRecordsUrl}`;
  }
}

/** Salesforce answers an object the user can't see as 400 (INVALID_TYPE), not 403. */
async function seeable<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) {
    throw e instanceof HttpError && e.status === 400 ? new HttpError(e.message, 403) : e;
  }
}

export const salesforceLive: LiveSource = {
  policy(config): HttpPolicy {
    const u = base(config);
    if (config.accessToken === undefined && (typeof config.clientId !== "string" || config.clientSecret === undefined)) {
      throw new InventoryError("salesforce config: accessToken, or clientId and clientSecret, are required");
    }
    return {
      hosts: [u.hostname],
      readPosts: [tokenUrl(config)],
      denyPaths: [/^(?!\/services\/data\/v\d+\.\d+\/query(\/[A-Za-z0-9-]+)?$|\/services\/oauth2\/token$)/],
    };
  },

  async pull(client, config, secret, warn) {
    const origin = base(config).origin;
    const h = { authorization: `Bearer ${await token(client, config, secret)}`, accept: "application/json" };
    const counts = new Map<string, number>();
    const named = (prefix: string, pages: Doc[]): InputFile[] => pages.map((p) => {
      counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
      return { name: `${prefix}-${counts.get(prefix)}.json`, content: JSON.stringify(p) };
    });
    const users = [
      ...await query(client, origin, QUERIES.usersByProfile, h),
      ...await query(client, origin, QUERIES.usersByLicense, h),
      ...await query(client, origin, QUERIES.usersByPermissionSet, h),
    ];
    const out = named("users", users);
    const ids = [...new Set(users.flatMap((p) => (p.records as { Id?: unknown }[]).map((r) => String(r.Id))))];
    if (ids.some((i) => !ID.test(i))) throw new InventoryError("salesforce: a user id that isn't one");
    out.push(...await optional(warn, "Salesforce", "permission sets", "View Setup and Configuration", async () => {
      const pages: Doc[] = [];
      for (let i = 0; i < ids.length; i += CHUNK) pages.push(...await seeable(() => query(client, origin, QUERIES.assignments(ids.slice(i, i + CHUNK)), h)));
      return named("permission-set-assignments", pages);
    }));
    out.push(...await optional(warn, "Salesforce", "connected apps", "View Setup and Configuration",
      async () => named("connected-apps", await seeable(() => query(client, origin, QUERIES.connectedApps, h)))));
    out.push(...await optional(warn, "Salesforce", "OAuth token use", "Customize Application",
      async () => named("oauth-tokens", await seeable(() => query(client, origin, QUERIES.oauthTokens, h)))));
    return out;
  },
};
