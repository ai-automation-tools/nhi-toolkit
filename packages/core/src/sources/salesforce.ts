// Salesforce import: SOQL query results, one file per page, as /services/data/vXX.X/query returns
// them ({ totalSize, done, records: [{ attributes: { type }, ... }] }):
//   users-<n>.json                      User, with Profile.* flags, Profile.UserLicense.MasterLabel, Manager.Name
//   permission-set-assignments-<n>.json PermissionSetAssignment, with PermissionSet.* flags
//   connected-apps-<n>.json             ConnectedApplication
//   oauth-tokens-<n>.json               OauthToken: AppName, UserId, LastUsedDate, UseCount, CreatedDate only
// Fields from Salesforce's Object Reference (User, Profile, PermissionSet, PermissionSetAssignment,
// ConnectedApplication, OauthToken; read 2026-12-10).
//
// A user is non-human when its profile or an assigned permission set is API Only
// (PermissionsApiUserOnly), or its license is Salesforce Integration. People are dropped. Each such
// user gets its profile and its permission sets as grants, graded from their system permissions;
// its last login is its last use; its manager is its owner. Each connected app is an oauth-app,
// with how many users hold a token for it and when one was last used. A page holding an OAuth
// token's value is refused.
import { InventoryError, isoTime, readJson } from "../json.ts";
import type { Mapper } from "../mapper.ts";
import type { Access, Grant, Identity, InputFile } from "../types.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const obj = (v: unknown): Obj => (isObj(v) ? v : {});
const records = (doc: unknown) => (isObj(doc) && Array.isArray(doc.records) && "done" in doc && doc.records.every(isObj) ? (doc.records as Obj[]) : null);

const TYPES = ["User", "PermissionSetAssignment", "ConnectedApplication", "OauthToken"] as const;
type Kind = (typeof TYPES)[number] | "empty";
function kindOf(doc: unknown): Kind | null {
  const list = records(doc);
  if (!list) return null;
  if (list.length === 0) return "empty";
  const type = str(obj(list[0].attributes).type);
  return (TYPES as readonly string[]).includes(type) && list.every((r) => obj(r.attributes).type === type) ? (type as Kind) : null;
}

const ADMIN = ["ModifyAllData", "AuthorApex", "ManageUsers", "CustomizeApplication", "ModifyMetadata", "ManageProfilesPermissionsets", "AssignPermissionSets"];
/** ponytail: graded from system permissions only; object permissions (ObjectPermissions) are the upgrade. */
export function salesforceAccess(p: Obj): Access {
  if (ADMIN.some((k) => p[`Permissions${k}`] === true)) return "admin";
  if (p.PermissionsViewAllData === true) return "read";
  return "other";
}
const TOKEN_FIELD = /^(AccessToken|RequestToken|DeleteToken|RefreshToken|ConsumerSecret)$/i;
const time = (v: unknown, file: string) => (typeof v === "string" && v ? isoTime(v, file) : undefined);

function read(files: InputFile[]): Identity[] {
  const users = new Map<string, { u: Obj; file: string }>();
  const sets = new Map<string, { a: Obj; file: string }[]>();
  const apps: { a: Obj; file: string }[] = [];
  const tokens: { t: Obj; file: string }[] = [];
  for (const f of files) {
    const doc = readJson(f);
    const kind = kindOf(doc);
    const list = records(doc) ?? [];
    if (list.some((r) => Object.keys(r).some((k) => TOKEN_FIELD.test(k)))) {
      throw new InventoryError(`${f.name}: a page holds an OAuth token or secret; select AppName, UserId, LastUsedDate, UseCount and CreatedDate only, and delete this file`);
    }
    for (const r of list) {
      if (kind === "User" && str(r.Id) && !users.has(str(r.Id))) users.set(str(r.Id), { u: r, file: f.name });
      if (kind === "PermissionSetAssignment") sets.set(str(r.AssigneeId), [...(sets.get(str(r.AssigneeId)) ?? []), { a: r, file: f.name }]);
      if (kind === "ConnectedApplication") apps.push({ a: r, file: f.name });
      if (kind === "OauthToken") tokens.push({ t: r, file: f.name });
    }
  }
  const out: Identity[] = [];
  for (const [id, { u, file }] of users) {
    const profile = obj(u.Profile);
    const assigned = (sets.get(id) ?? []).filter(({ a }) => obj(a.PermissionSet).IsOwnedByProfile !== true);
    const license = str(obj(profile.UserLicense).MasterLabel);
    const apiOnly = profile.PermissionsApiUserOnly === true || assigned.some(({ a }) => obj(a.PermissionSet).PermissionsApiUserOnly === true);
    if (!apiOnly && license !== "Salesforce Integration") continue;
    const created = time(u.CreatedDate, file);
    const login = time(u.LastLoginDate, file);
    const grants: Grant[] = [
      ...(str(profile.Name) ? [{ id: `profile/${str(profile.Name)}`, resource: "salesforce:org", permission: `profile:${str(profile.Name)}`, access: salesforceAccess(profile), usageKnown: false }] : []),
      ...assigned.map(({ a }): Grant => {
        const ps = obj(a.PermissionSet);
        const name = str(ps.Name) || str(a.PermissionSetId);
        return { id: `permission-set/${name}`, resource: "salesforce:org", permission: `permission-set:${name}`, access: salesforceAccess(ps), usageKnown: false };
      }),
    ];
    out.push({
      id: `salesforce:user/${id}`,
      kind: "service-account",
      platform: "salesforce",
      displayName: str(u.Username) || str(u.Name) || id,
      owner: str(obj(u.Manager).Name) ? { name: str(obj(u.Manager).Name) } : null,
      status: u.IsActive === false ? "disabled" : "active",
      ...(created && { createdAt: created }),
      lastUsedAt: login ?? null,
      grants,
      tags: [...(license ? [`license:${license}`] : []), ...(apiOnly ? ["api-only"] : [])],
      usageLevel: "per-identity",
    });
  }
  // Connected apps, with their tokens folded in by name; a token for an app not listed is its own app.
  const byName = new Map<string, { name: string; id?: string; created?: string; users: Set<string>; last?: string; hasTokens: boolean }>();
  const app = (name: string) => byName.get(name) ?? (byName.set(name, { name, users: new Set(), hasTokens: false }), byName.get(name)!);
  for (const { a, file } of apps) Object.assign(app(str(a.Name) || str(a.Id)), { id: str(a.Id), created: time(a.CreatedDate, file) });
  for (const { t, file } of tokens) {
    const a = app(str(t.AppName) || "unnamed app");
    a.hasTokens = true;
    if (str(t.UserId)) a.users.add(str(t.UserId));
    const used = time(t.LastUsedDate, file);
    if (used && (!a.last || used > a.last)) a.last = used;
  }
  const tokensRead = tokens.length > 0 || files.some((f) => /^oauth-tokens-/i.test(f.name));
  for (const a of byName.values()) {
    out.push({
      id: `salesforce:app/${a.id || a.name.replace(/[^A-Za-z0-9._-]+/g, "-")}`,
      kind: "oauth-app",
      platform: "salesforce",
      displayName: a.name,
      owner: null,
      status: "active",
      ...(a.created && { createdAt: a.created }),
      ...(tokensRead && { lastUsedAt: a.last ?? null }),
      grants: [],
      tags: tokensRead ? [`users:${a.users.size}`] : [],
      usageLevel: tokensRead ? "per-identity" : "none",
    });
  }
  return out;
}

export const salesforceMapper: Mapper = {
  name: "salesforce",
  accepts: (doc) => kindOf(doc) !== null,
  parse: (files) => read(files),
};
