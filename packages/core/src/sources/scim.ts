// SCIM 2.0 import: `/Users` (and optionally `/Groups`) list-response pages, as an export writes
// them page by page (`startIndex`, `count`). SCIM has no notion of a non-human identity, so a
// `scim-map.json` says which records are: the attribute to test and the values that mean an NHI,
// with the kind each one maps to, plus the attribute that names the owner.
//
//   { "scimMap": 1, "platform": "identityiq",
//     "nhi": { "attribute": "userType", "kinds": { "RPA/Bots": "bot", "Service": "service-account" } },
//     "owner": "urn:ietf:params:scim:schemas:sailpoint:1.0:User:administrator" }
//
// Shapes: RFC 7643 (User, Group, meta, the enterprise extension) and RFC 7644 §3.4.2 (ListResponse,
// startIndex, totalResults). Attribute names are case-insensitive (RFC 7643 §2.1); an extension
// attribute is written `<schema URN>:<attribute>`. Group membership becomes grants, with no use
// record: SCIM keeps none.
import { correlationKey, KEY_PREFIXES, type KeyPrefix } from "../correlate.ts";
import { InventoryError, isoTime, readJson } from "../json.ts";
import type { Mapper } from "../mapper.ts";
import type { Grant, Identity, InputFile } from "../types.ts";

export const SCIM_MAP_FILE = "scim-map.json";
const LIST = "urn:ietf:params:scim:api:messages:2.0:ListResponse";
const USER = "urn:ietf:params:scim:schemas:core:2.0:User";
const GROUP = "urn:ietf:params:scim:schemas:core:2.0:Group";
const KINDS = new Set(["ai-agent", "service-account", "bot", "ci-job", "mcp-server", "oauth-app", "workload", "privileged-account", "api-key", "workload-identity", "other"]);

export interface ScimMap {
  scimMap: 1;
  platform: string;
  /** Which records are NHIs: `attribute`'s value is a key of `kinds`, which gives the schema kind. */
  nhi: { attribute: string; kinds: Record<string, string> };
  /** The attribute naming the accountable person (a reference with `displayName`, or text). */
  owner?: string;
  /** An attribute holding the last time the account was used, if the server keeps one. */
  lastUsedAt?: string;
  /** Attributes that name the same account elsewhere, by key prefix, e.g. { "appid": "…:applicationId" }. */
  keys?: Partial<Record<KeyPrefix, string>>;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isList = (doc: unknown): doc is Obj & { Resources?: unknown[] } =>
  isObj(doc) && Array.isArray(doc.schemas) && doc.schemas.includes(LIST);
const isMap = (doc: unknown): doc is ScimMap => isObj(doc) && doc.scimMap === 1;

/** A key of `o`, matched case-insensitively. */
const get = (o: unknown, key: string): unknown =>
  isObj(o) ? o[Object.keys(o).find((k) => k.toLowerCase() === key.toLowerCase()) ?? key] : undefined;

/** `userType`, `name.formatted`, or `<schema URN>:<attribute>[.sub]`. */
export function attribute(resource: Obj, path: string): unknown {
  let base: unknown = resource;
  let rest = path;
  if (path.toLowerCase().startsWith("urn:")) {
    const i = path.lastIndexOf(":");
    base = get(resource, path.slice(0, i));
    rest = path.slice(i + 1);
  }
  return rest.split(".").reduce<unknown>((o, k) => get(o, k), base);
}

function readMap(files: InputFile[]): ScimMap {
  const maps = files.filter((f) => f.name.toLowerCase().endsWith(".json")).map(readJson).filter(isMap);
  if (maps.length !== 1) throw new InventoryError(`a scim folder needs exactly one ${SCIM_MAP_FILE} (found ${maps.length})`);
  const m = maps[0];
  if (typeof m.platform !== "string" || !/^[a-z0-9-]+$/.test(m.platform)) throw new InventoryError(`${SCIM_MAP_FILE}: platform must be lower-case letters, digits or '-'`);
  if (!isObj(m.nhi) || typeof m.nhi.attribute !== "string" || !isObj(m.nhi.kinds) || Object.keys(m.nhi.kinds).length === 0) {
    throw new InventoryError(`${SCIM_MAP_FILE}: nhi needs an attribute and at least one value in kinds`);
  }
  const bad = Object.values(m.nhi.kinds).filter((k) => !KINDS.has(k));
  if (bad.length) throw new InventoryError(`${SCIM_MAP_FILE}: unknown kind(s) ${bad.join(", ")}`);
  if (m.keys !== undefined && (!isObj(m.keys) || Object.entries(m.keys).some(([k, v]) => !(KEY_PREFIXES as readonly string[]).includes(k) || typeof v !== "string"))) {
    throw new InventoryError(`${SCIM_MAP_FILE}: keys maps a prefix (${KEY_PREFIXES.join(", ")}) to an attribute name`);
  }
  return m;
}

/** Every resource of one type across the pages, by id, with the largest totalResults any page gave. */
function resources(files: InputFile[], schema: string) {
  const byId = new Map<string, { resource: Obj; file: string }>();
  let total = 0;
  for (const file of files) {
    const doc = readJson(file);
    if (!isList(doc)) continue;
    const items = (doc.Resources ?? []).filter(isObj).filter((r) => Array.isArray(r.schemas) && r.schemas.includes(schema));
    if (items.length === 0) continue;
    total = Math.max(total, typeof doc.totalResults === "number" ? doc.totalResults : 0);
    for (const r of items) {
      if (typeof r.id !== "string" || r.id === "") throw new InventoryError(`${file.name}: a ${schema.endsWith("Group") ? "group" : "user"} has no id`);
      byId.set(r.id, { resource: r, file: file.name });
    }
  }
  return { byId, total };
}

/** Emails, plus each attribute the map names under `keys`, in their exact-key form. */
function keysOf(user: Obj, emails: string[], map: ScimMap): string[] {
  const keys = [
    ...emails.map((e) => correlationKey("email", e)),
    ...Object.entries(map.keys ?? {}).map(([prefix, path]) => {
      const v = attribute(user, path!);
      return typeof v === "string" ? correlationKey(prefix as KeyPrefix, v) : null;
    }),
  ];
  return [...new Set(keys.filter((k): k is string => k !== null))];
}

/**
 * The owner the map's attribute names. A reference to a user in these pages adds that user's
 * primary email and, when the server says the account is disabled, `active: false`: a leaver.
 */
function owner(user: Obj, path: string | undefined, users: Map<string, { resource: Obj }>): Identity["owner"] | undefined {
  if (!path) return undefined;
  const v = attribute(user, path);
  const name = isObj(v) ? (get(v, "displayName") ?? get(v, "value")) : v;
  if (typeof name !== "string" || name === "") return null;
  const ref = isObj(v) && typeof get(v, "value") === "string" ? users.get(get(v, "value") as string)?.resource : undefined;
  if (!ref) return { name };
  const emails = ((get(ref, "emails") as unknown[] | undefined) ?? []).filter(isObj);
  const email = get(emails.find((e) => get(e, "primary") === true) ?? emails[0] ?? {}, "value");
  return {
    name: typeof get(ref, "displayName") === "string" ? (get(ref, "displayName") as string) : name,
    ...(typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && { email }),
    ...(get(ref, "active") === false && { active: false }),
  };
}

export const scimMapper: Mapper = {
  name: "scim",
  accepts: (doc) => isMap(doc) || isList(doc),
  parse(files) {
    const map = readMap(files);
    const users = resources(files, USER).byId;
    const groups = resources(files, GROUP).byId;
    // Group membership from either side: a user's `groups`, or a group's `members`.
    const memberOf = new Map<string, Map<string, string>>();
    const join = (user: string, group: string, name: string) => {
      if (!memberOf.has(user)) memberOf.set(user, new Map());
      memberOf.get(user)!.set(group, name);
    };
    for (const [gid, { resource: g }] of groups) {
      for (const m of (get(g, "members") as unknown[] | undefined) ?? []) {
        const v = get(m, "value");
        if (typeof v === "string") join(v, gid, String(get(g, "displayName") ?? gid));
      }
    }
    const out: Identity[] = [];
    for (const [uid, { resource: u, file }] of users) {
      const flag = attribute(u, map.nhi.attribute);
      const kind = typeof flag === "string" ? map.nhi.kinds[flag] : undefined;
      if (!kind) continue;
      for (const m of (get(u, "groups") as unknown[] | undefined) ?? []) {
        const v = get(m, "value");
        if (typeof v === "string") join(uid, v, String(get(m, "display") ?? groups.get(v)?.resource.displayName ?? v));
      }
      const grants: Grant[] = [...(memberOf.get(uid) ?? [])].map(([gid, name]) => ({
        id: `group/${gid}`, resource: `${map.platform}:group/${name}`, permission: "member", usageKnown: false,
      }));
      const emails = ((get(u, "emails") as unknown[] | undefined) ?? []).map((e) => get(e, "value")).filter((e): e is string => typeof e === "string");
      const active = get(u, "active");
      const who = owner(u, map.owner, users);
      const used = map.lastUsedAt ? attribute(u, map.lastUsedAt) : undefined;
      out.push({
        id: `${map.platform}:${uid}`,
        kind: kind as Identity["kind"],
        platform: map.platform as Identity["platform"],
        displayName: String(get(u, "displayName") ?? get(u, "userName") ?? uid),
        status: active === true ? "active" : active === false ? "disabled" : "unknown",
        ...(who !== undefined && { owner: who }),
        ...(isObj(get(u, "meta")) && get(get(u, "meta"), "created") ? { createdAt: isoTime(get(get(u, "meta"), "created"), file) } : {}),
        ...(map.lastUsedAt ? { lastUsedAt: isoTime(used ?? null, file) } : {}),
        usageLevel: map.lastUsedAt ? "per-identity" : "none",
        ...(keysOf(u, emails, map).length && { correlationKeys: keysOf(u, emails, map) }),
        grants,
      });
    }
    return out;
  },
  missing(files) {
    const gaps = [["users", resources(files, USER)], ["groups", resources(files, GROUP)]] as const;
    const short = gaps.filter(([, r]) => r.byId.size < r.total).map(([name, r]) => `${name}: ${r.byId.size} of ${r.total} read`);
    return short.length ? `${short.join("; ")} (a page is missing)` : null;
  },
};
