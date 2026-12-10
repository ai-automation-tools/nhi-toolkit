// HashiCorp Vault, live: the pages core's vault mapper reads, pulled read-only. Built from
// developer.hashicorp.com/vault/api-docs (read 2026-12-10) with fictional fixtures; doc-built
// until run against a Vault its user owns.
//
// Config: { "address": "https://vault.example.com:8200", "token": "env:NHI_VAULT_TOKEN" }
//   optional: "namespace": "admin" (Enterprise, HCP), "approleMounts": ["approle"] (else read from sys/auth)
// A token with this policy reads everything here and no secret:
//   path "identity/entity/id"   { capabilities = ["list"] }
//   path "identity/entity/id/*" { capabilities = ["read"] }
//   path "sys/auth"             { capabilities = ["read"] }
//   path "auth/approle/role"    { capabilities = ["list"] }
//   path "auth/approle/role/+"  { capabilities = ["read"] }
//   path "auth/approle/role/+/secret-id" { capabilities = ["list"] }
//   path "auth/approle/role/+/secret-id-accessor/lookup" { capabilities = ["update"] }
// The lookup is a POST that only reads (Vault registers it as an update); it is the one POST allowed.
import { InventoryError, MACHINE_AUTH, type InputFile } from "@nhi-toolkit/core";
import { HttpError, optional, type HttpPolicy } from "./http.ts";
import type { InstanceConfig, LiveSource } from "./live.ts";

const NAME = /^[A-Za-z0-9_.-]+$/;
const MAX_ITEMS = 100_000;

function origin(config: InstanceConfig): { url: string; host: string } {
  const u = typeof config.address === "string" && URL.canParse(config.address) ? new URL(config.address) : null;
  if (!u || u.protocol !== "https:" || (u.pathname !== "/" && u.pathname !== "") || u.search || u.username) {
    throw new InventoryError("vault config: address is the Vault's https://<host>[:port]");
  }
  return { url: u.origin, host: u.hostname };
}

function mounts(config: InstanceConfig): string[] | null {
  if (config.approleMounts === undefined) return null;
  const m = config.approleMounts;
  if (!Array.isArray(m) || !m.every((x) => typeof x === "string" && NAME.test(x))) throw new InventoryError("vault config: approleMounts is a list of mount names, such as [\"approle\"]");
  return m as string[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

export const vaultLive: LiveSource = {
  policy(config): HttpPolicy {
    const o = origin(config);
    mounts(config);
    if (config.token === undefined) throw new InventoryError("vault config: token (e.g. \"env:NHI_VAULT_TOKEN\") is required");
    if (config.namespace !== undefined && (typeof config.namespace !== "string" || !/^[A-Za-z0-9_./-]+$/.test(config.namespace))) throw new InventoryError("vault config: namespace is a namespace path");
    const esc = o.url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return {
      hosts: [o.host],
      readPosts: [new RegExp(`${esc}/v1/auth/[A-Za-z0-9_.-]+/role/[A-Za-z0-9_.-]+/secret-id-accessor/lookup`)],
      // Secret values, role IDs, minted credentials and wrapping are never asked for.
      denyPaths: [/\/role-id$/, /\/(creds|data|wrapping)\//, /\/token\/create/, /\/secret-id\/lookup$/, /\/identity\/oidc\/token/],
    };
  },

  async pull(client, config, secret, warn) {
    const base = `${origin(config).url}/v1`;
    const h: Record<string, string> = { "x-vault-token": await secret(String(config.token)) };
    if (typeof config.namespace === "string") h["x-vault-namespace"] = config.namespace;
    // An empty LIST answers 404.
    const list = async (path: string): Promise<Obj> => {
      try {
        const d = (await client.get(`${base}/${path}?list=true`, h)) as Obj;
        return isObj(d?.data) ? d.data : {};
      } catch (e) {
        if (e instanceof HttpError && e.status === 404) return {};
        throw e;
      }
    };
    const keys = (d: Obj) => (Array.isArray(d.keys) ? (d.keys as unknown[]).map(String) : []);
    const out: InputFile[] = [];

    // Entities: one read per entity whose aliases are all machine logins (the list says which).
    const ents = await list("identity/entity/id");
    const info = isObj(ents.key_info) ? ents.key_info : {};
    const ids = keys(ents);
    if (ids.length > MAX_ITEMS) throw new InventoryError(`vault: more than ${MAX_ITEMS} entities`);
    for (const id of ids) {
      if (!/^[0-9a-f-]+$/i.test(id)) throw new InventoryError("vault: an entity id that isn't one");
      const aliases = isObj(info[id]) && Array.isArray((info[id] as Obj).aliases) ? ((info[id] as Obj).aliases as unknown[]).filter(isObj) : null;
      if (aliases && (!aliases.length || !aliases.every((a) => MACHINE_AUTH.has(String(a.mount_type))))) continue;
      const doc = (await client.get(`${base}/identity/entity/id/${id}`, h)) as Obj;
      // Alias names (an AppRole alias is its role ID) never leave the pull.
      if (isObj(doc.data) && Array.isArray(doc.data.aliases)) doc.data.aliases = (doc.data.aliases as unknown[]).filter(isObj).map((a) => ({ mount_type: a.mount_type, mount_path: a.mount_path }));
      out.push({ name: `entity-${id}.json`, content: JSON.stringify({ data: doc.data }) });
    }

    // AppRole: every role, and each secret ID's accessor metadata.
    let approle = mounts(config);
    if (!approle) {
      approle = [];
      await optional(warn, "Vault", "auth mounts (AppRole roles)", "read on sys/auth, or approleMounts in config", async () => {
        const d = (await client.get(`${base}/sys/auth`, h)) as Obj;
        const m = isObj(d.data) ? d.data : d;
        approle = Object.entries(m).filter(([, v]) => isObj(v) && v.type === "approle").map(([k]) => k.replace(/\/$/, "")).filter((k) => NAME.test(k));
        return [];
      });
    }
    for (const mount of approle) {
      for (const role of keys(await list(`auth/${mount}/role`))) {
        if (!NAME.test(role)) throw new InventoryError("vault: a role name that isn't one");
        const r = (await client.get(`${base}/auth/${mount}/role/${role}`, h)) as Obj;
        out.push({ name: `approle-role-${mount}--${role}.json`, content: JSON.stringify({ data: r.data }) });
        const lookups: unknown[] = [];
        for (const accessor of keys(await list(`auth/${mount}/role/${role}/secret-id`))) {
          const l = (await client.post(`${base}/auth/${mount}/role/${role}/secret-id-accessor/lookup`, JSON.stringify({ secret_id_accessor: accessor }), { ...h, "content-type": "application/json" })) as Obj;
          lookups.push(l.data);
        }
        out.push({ name: `approle-secret-ids-${mount}--${role}.json`, content: JSON.stringify(lookups) });
      }
    }
    return out;
  },
};
