// HashiCorp Vault import: the workload identities Vault itself knows, as its HTTP API returns them.
//   entity-<id>.json                       GET  /v1/identity/entity/id/:id
//   approle-role-<mount>--<role>.json      GET  /v1/auth/:mount/role/:role
//   approle-secret-ids-<mount>--<role>.json  each POST /v1/auth/:mount/role/:role/secret-id-accessor/lookup's
//                                          `data`, as one array (accessor metadata; never a secret ID)
// Shapes from developer.hashicorp.com/vault/api-docs (secret/identity/entity, auth/approle; read
// 2026-12-10).
//
// An AppRole role is a workload whose secret IDs are its credentials (the accessor is the
// fingerprint; a secret_id_ttl of 0 is a secret that never expires). An identity entity counts as
// non-human when every alias comes from a machine auth method (approle, kubernetes, jwt, cert, a
// cloud); an entity with a person's login (userpass, ldap, oidc, okta, github) is left out. Alias
// names are never read: an AppRole alias is named by its role ID. Policies become grants; only
// `root` is graded (admin). Vault records no use here, and keeps no owner: an entity's `owner`
// metadata is read as one.
import { InventoryError, isoTime, readJson } from "../json.ts";
import type { Mapper } from "../mapper.ts";
import type { Credential, Grant, Identity, InputFile } from "../types.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export const MACHINE_AUTH = new Set(["approle", "kubernetes", "jwt", "cert", "aws", "gcp", "azure", "alicloud", "oci", "cf"]);
const ROLE_FILE = /^approle-(role|secret-ids)-([A-Za-z0-9_.-]+)--([A-Za-z0-9_.-]+)\.json$/i;
/** Fields that would hold a credential: refused, never read. */
const SECRET_FIELD = /^(secret_id|role_id|client_token|token)$/;
/** Vault's zero time: no expiry. */
const NEVER = /^0001-01-01/;

type Kind = "entity" | "role" | "secret-ids" | "empty";
function kindOf(doc: unknown): Kind | null {
  if (Array.isArray(doc)) {
    if (doc.length === 0) return "empty";
    return doc.every((o) => isObj(o) && "secret_id_accessor" in o) ? "secret-ids" : null;
  }
  const d = isObj(doc) && isObj(doc.data) ? doc.data : null;
  if (!d) return null;
  if ("aliases" in d && "policies" in d && typeof d.id === "string") return "entity";
  if ("token_policies" in d && "bind_secret_id" in d) return "role";
  return null;
}

const time = (v: unknown, file: string) => (typeof v === "string" && v && !NEVER.test(v) ? isoTime(v, file) : undefined);
const grants = (policies: string[]): Grant[] => policies.filter((p) => p !== "default").map((p) => ({
  id: `policy/${p}`, resource: "vault", permission: p, ...(p === "root" && { access: "admin" as const }), usageKnown: false,
}));

function refuseSecrets(o: unknown, file: string) {
  const walk = (v: unknown): boolean => (Array.isArray(v) ? v.some(walk) : isObj(v) && Object.entries(v).some(([k, x]) => SECRET_FIELD.test(k) || walk(x)));
  if (walk(o)) throw new InventoryError(`${file}: a page holds a secret ID, role ID or token; export accessors and metadata only, and delete this file`);
}

function entity(d: Obj, file: string): Identity | null {
  const aliases = (Array.isArray(d.aliases) ? d.aliases : []).filter(isObj);
  const types = [...new Set(aliases.map((a) => str(a.mount_type)))];
  if (!types.length || !types.every((t) => MACHINE_AUTH.has(t))) return null;
  const meta = isObj(d.metadata) ? d.metadata : {};
  const createdAt = time(d.creation_time, file);
  return {
    id: `vault:entity/${str(d.id)}`,
    kind: "workload",
    platform: "vault",
    displayName: str(d.name) || str(d.id),
    ...(meta.owner ? { owner: { name: str(meta.owner) } } : {}),
    status: d.disabled === true ? "disabled" : "active",
    ...(createdAt && { createdAt }),
    grants: grants(strs(d.policies)),
    tags: types.map((t) => `auth:${t}`),
    usageLevel: "none",
  };
}

function role(d: Obj, mount: string, name: string, secretIds: Obj[], file: string): Identity {
  const credentials = secretIds.map((s): Credential => {
    const createdAt = time(s.creation_time, file);
    const expiresAt = time(s.expiration_time, file);
    return {
      id: `secret-id/${str(s.secret_id_accessor)}`, type: "api-key", fingerprint: str(s.secret_id_accessor), location: "platform",
      ...(createdAt && { createdAt }), ...(expiresAt ? { expiresAt } : { expiresAt: null }),
    };
  });
  return {
    id: `vault:approle/${mount}/${name}`,
    kind: "workload",
    platform: "vault",
    displayName: `${mount}/${name}`,
    status: "active",
    credentials,
    grants: grants(strs(d.token_policies)),
    tags: ["auth:approle", ...(d.bind_secret_id === false ? ["bind-secret-id:false"] : []), ...(strs(d.secret_id_bound_cidrs).length ? [] : ["secret-id-cidrs:any"])],
    usageLevel: "none",
  };
}

function read(files: InputFile[]): Identity[] {
  const pages = files.map((f) => ({ f, doc: readJson(f) })).map((p) => ({ ...p, kind: kindOf(p.doc) }));
  const roles = new Map<string, { d: Obj; mount: string; name: string; file: string }>();
  const secretIds = new Map<string, Obj[]>();
  const out: Identity[] = [];
  for (const { f, doc, kind } of pages) {
    refuseSecrets(doc, f.name);
    if (kind === "entity") {
      const e = entity((doc as Obj).data as Obj, f.name);
      if (e) out.push(e);
      continue;
    }
    if (kind !== "role" && kind !== "secret-ids" && !(kind === "empty" && ROLE_FILE.test(f.name))) continue;
    const m = ROLE_FILE.exec(f.name);
    if (!m) throw new InventoryError(`${f.name}: an AppRole page is named approle-role-<mount>--<role>.json or approle-secret-ids-<mount>--<role>.json, so it says whose it is`);
    const key = `${m[2]}/${m[3]}`;
    if (m[1] === "role") roles.set(key, { d: (doc as Obj).data as Obj, mount: m[2], name: m[3], file: f.name });
    else secretIds.set(key, (doc as unknown[]).filter(isObj));
  }
  for (const [key, r] of roles) out.push(role(r.d, r.mount, r.name, secretIds.get(key) ?? [], r.file));
  return out;
}

export const vaultMapper: Mapper = {
  name: "vault",
  accepts: (doc) => kindOf(doc) !== null,
  parse: (files) => read(files),
};
