// GitHub import: one organisation's machine access, as the REST API (2022-11-28) returns it:
//   org.json                            GET /orgs/{org} (which organisation the pages are about)
//   { installations: [...] }            GET /orgs/{org}/installations
//   [ { token_id, token_name, ... } ]   GET /orgs/{org}/personal-access-tokens (GitHub App tokens only)
//   [ { credential_id, ... } ]          GET /orgs/{org}/credential-authorizations (SAML SSO orgs)
//   deploy-keys-<repo>.json             GET /repos/{org}/{repo}/keys (the page names its repository)
//   repositories.json                   GET /orgs/{org}/repos (name, full_name, archived: which repos are archived)
//   pat-repositories-<id>.json          GET /orgs/{org}/personal-access-tokens/{id}/repositories (a token
//                                       with selected repositories; the page names the token's id)
// Shapes from GitHub's public OpenAPI description (github.com/github/rest-api-description,
// descriptions/ghec; read 2026-12-10).
//
// An app installation is an oauth-app with one grant per permission. A fine-grained token with
// access to the org is an api-key owned by its member, with its last use. An SSO-authorised
// credential (classic token, SSH key, app or OAuth token) is owned by the member who authorised
// it, with one grant per scope and its last access. A deploy key is a credential on one
// repository, read or write, with its last use, tagged target-archived when its repository is
// archived (the key outlived its use). `token_last_eight` is never read.
import { InventoryError, isoTime, readJson } from "../json.ts";
import type { Mapper } from "../mapper.ts";
import type { Access, Credential, Grant, Identity, InputFile } from "../types.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const arr = (doc: unknown, test: (o: Obj) => boolean) => Array.isArray(doc) && doc.length > 0 && doc.every((o) => isObj(o) && test(o));

const DEPLOY_KEYS = /^deploy-keys-([A-Za-z0-9._-]+)\.json$/i;
const PAT_REPOS = /^pat-repositories-(\d+)\.json$/i;
const ORG_REPOS = /^repositories(-\d+)?\.json$/i;
type Kind = "org" | "installations" | "pats" | "sso" | "deploy-keys" | "repos" | "empty";

function kindOf(doc: unknown): Kind | null {
  if (Array.isArray(doc) && doc.length === 0) return "empty";
  if (isObj(doc) && doc.type === "Organization" && typeof doc.login === "string") return "org";
  if (isObj(doc) && Array.isArray(doc.installations)) return "installations";
  if (arr(doc, (o) => "token_id" in o && "token_name" in o)) return "pats";
  if (arr(doc, (o) => "full_name" in o && "name" in o && !("key" in o))) return "repos";
  if (arr(doc, (o) => "credential_id" in o && "credential_type" in o)) return "sso";
  if (arr(doc, (o) => "read_only" in o && "title" in o)) return "deploy-keys";
  return null;
}

const ACCESS: Record<string, Access> = { read: "read", write: "write", admin: "admin" };
/** A classic OAuth scope's grade: admin:* admin, write:* and repo write, read:* read. */
export function scopeAccess(scope: string): Access {
  if (scope.startsWith("admin:") || scope === "delete_repo" || scope === "site_admin") return "admin";
  if (scope.startsWith("read:")) return "read";
  return scope === "repo" || scope.startsWith("write:") || scope.startsWith("public_repo") || scope === "workflow" ? "write" : "other";
}

const time = (v: unknown, file: string) => (v ? isoTime(v, file) : null);

function installation(i: Obj, file: string): Identity {
  const org = str(isObj(i.account) ? i.account.login : "");
  const scope = i.repository_selection === "all" ? `github:org/${org}` : `github:org/${org}/repos (selected)`;
  return {
    id: `github:installation/${str(i.id)}`,
    kind: "oauth-app",
    platform: "github",
    displayName: str(i.app_slug),
    status: i.suspended_at ? "disabled" : "active",
    ...(i.created_at ? { createdAt: isoTime(i.created_at, file) } : {}),
    grants: Object.entries(isObj(i.permissions) ? i.permissions : {}).map(([p, level]): Grant => ({
      id: `permission/${p}`, resource: scope, permission: `${p}:${str(level)}`, ...(ACCESS[str(level)] && { access: ACCESS[str(level)] }), usageKnown: false,
    })),
    // GitHub's installation list doesn't name an app's owner, so an app the org built itself counts too.
    tags: [`app:${str(i.app_slug)}`, `repositories:${str(i.repository_selection)}`, "third-party"],
    usageLevel: "none",
  };
}

function pat(t: Obj, org: string, file: string, reach?: string[]): Identity {
  const perms = isObj(t.permissions) ? t.permissions : {};
  // A token with selected repositories names each one when its repositories page was pulled.
  const repos = t.repository_selection === "all" ? [`github:org/${org}/repos`]
    : reach ? reach.map((r) => `github:repos/${org}/${r}`) : [`github:org/${org}/repos (selected)`];
  const where: Record<string, string[]> = { organization: [`github:org/${org}`], repository: repos, other: [`github:org/${org}`] };
  const lastUsedAt = time(t.token_last_used_at, file);
  return {
    id: `github:pat/${str(t.id)}`,
    kind: "api-key",
    platform: "github",
    displayName: str(t.token_name),
    owner: isObj(t.owner) && t.owner.login ? { name: str(t.owner.login) } : null,
    status: t.token_expired === true ? "disabled" : "active",
    ...(t.access_granted_at ? { createdAt: isoTime(t.access_granted_at, file) } : {}),
    lastUsedAt,
    credentials: [{
      id: `pat/${str(t.token_id)}`, type: "personal-access-token", location: "unknown",
      ...(t.token_expires_at ? { expiresAt: isoTime(t.token_expires_at, file) } : {}), lastUsedAt,
    }],
    grants: Object.entries(where).flatMap(([group, resources]) => resources.flatMap((resource) =>
      Object.entries(isObj(perms[group]) ? (perms[group] as Obj) : {}).map(([p, level]): Grant => ({
        id: `${group}/${p}${resources.length > 1 || resource.startsWith("github:repos/") ? `@${resource.slice(resource.lastIndexOf("/") + 1)}` : ""}`, resource, permission: `${p}:${str(level)}`, ...(ACCESS[str(level)] && { access: ACCESS[str(level)] }), usageKnown: false,
      })))),
    tags: [`repositories:${str(t.repository_selection)}`, "fine-grained"],
    usageLevel: "per-identity",
  };
}

const SSO_KIND: Record<string, [Identity["kind"], Credential["type"]]> = {
  "personal access token": ["api-key", "personal-access-token"],
  "SSH key": ["other", "ssh-key"],
  "OAuth app token": ["oauth-app", "oauth-token"],
  "GitHub app token": ["oauth-app", "oauth-token"],
};

function sso(c: Obj, org: string, file: string): Identity {
  const [kind, type] = SSO_KIND[str(c.credential_type)] ?? ["other", "other"];
  const lastUsedAt = time(c.credential_accessed_at, file);
  const title = str(c.authorized_credential_title) || str(c.credential_type);
  return {
    id: `github:sso/${str(c.credential_id)}`,
    kind,
    platform: "github",
    displayName: `${str(c.login)}: ${title}`,
    owner: c.login ? { name: str(c.login) } : null,
    status: "active",
    ...(c.credential_authorized_at ? { createdAt: isoTime(c.credential_authorized_at, file) } : {}),
    lastUsedAt,
    credentials: [{
      id: `sso/${str(c.authorized_credential_id) || str(c.credential_id)}`, type, location: "unknown",
      ...(c.fingerprint ? { fingerprint: str(c.fingerprint) } : {}),
      ...(c.authorized_credential_expires_at ? { expiresAt: isoTime(c.authorized_credential_expires_at, file) } : {}),
      lastUsedAt,
    }],
    grants: (Array.isArray(c.scopes) ? c.scopes : []).map((s): Grant => ({
      id: `scope/${str(s)}`, resource: `github:org/${org}`, permission: str(s), access: scopeAccess(str(s)), usageKnown: false,
    })),
    tags: ["sso-authorized", `credential:${str(c.credential_type)}`],
    usageLevel: "per-identity",
  };
}

function deployKey(k: Obj, org: string, repo: string, file: string, archived: boolean): Identity {
  const lastUsedAt = time(k.last_used, file);
  return {
    id: `github:deploy-key/${repo}/${str(k.id)}`,
    kind: "other",
    platform: "github",
    displayName: `${repo}: ${str(k.title)}`,
    ...(k.added_by ? { owner: { name: str(k.added_by) } } : {}),
    status: k.enabled === false ? "disabled" : "active",
    ...(k.created_at ? { createdAt: isoTime(k.created_at, file) } : {}),
    lastUsedAt,
    credentials: [{ id: `deploy-key/${str(k.id)}`, type: "ssh-key", location: "unknown", ...(k.created_at ? { createdAt: isoTime(k.created_at, file) } : {}), lastUsedAt }],
    // A key used is known to use its one grant; one never used isn't judged: GitHub gives no window.
    grants: [{
      id: `repo/${repo}`, resource: `github:repos/${org}/${repo}`, permission: k.read_only === false ? "contents:write" : "contents:read",
      access: k.read_only === false ? "write" : "read", ...(lastUsedAt ? { lastUsedAt, usageKnown: true } : { usageKnown: false }),
    }],
    tags: ["deploy-key", ...(k.verified === false ? ["unverified"] : []), ...(archived ? ["target-archived"] : [])],
    usageLevel: "per-grant",
  };
}

function read(files: InputFile[]): Identity[] {
  const pages = files.map((f) => ({ f, doc: readJson(f) })).map((p) => ({ ...p, kind: kindOf(p.doc) }));
  const orgs = new Set(pages.filter((p) => p.kind === "org").map((p) => str((p.doc as Obj).login)));
  const org = [...orgs][0] ?? "";
  if (orgs.size > 1) throw new InventoryError(`a github folder holds one organisation (found ${[...orgs].join(", ")})`);
  const needOrg = pages.some((p) => p.kind === "pats" || p.kind === "sso" || p.kind === "deploy-keys");
  if (needOrg && !org) throw new InventoryError("a github folder with tokens, SSO credentials or deploy keys needs org.json (GET /orgs/{org}), so it says which organisation");
  const reach = new Map<string, string[]>();
  const archived = new Set<string>();
  for (const { f, doc, kind } of pages) {
    if (kind !== "repos") continue;
    if (ORG_REPOS.test(f.name)) {
      for (const r of doc as Obj[]) if (r.archived === true) archived.add(str(r.name));
      continue;
    }
    const id = PAT_REPOS.exec(f.name)?.[1];
    if (!id) throw new InventoryError(`${f.name}: a token's repositories page is named pat-repositories-<token id>.json, so it says whose they are`);
    reach.set(id, (doc as Obj[]).map((r) => str(r.name)).filter((n) => /^[A-Za-z0-9._-]+$/.test(n)));
  }
  return pages.flatMap(({ f, doc, kind }) => {
    if (kind === "installations") return ((doc as Obj).installations as unknown[]).filter(isObj).map((i) => installation(i, f.name));
    if (kind === "pats") return (doc as Obj[]).map((t) => pat(t, org, f.name, reach.get(str(t.id))));
    if (kind === "sso") return (doc as Obj[]).map((c) => sso(c, org, f.name));
    if (kind === "deploy-keys") {
      const repo = DEPLOY_KEYS.exec(f.name)?.[1];
      if (!repo) throw new InventoryError(`${f.name}: a deploy-keys page is named deploy-keys-<repo>.json, so it says whose they are`);
      return (doc as Obj[]).map((k) => deployKey(k, org, repo, f.name, archived.has(repo)));
    }
    return [];
  });
}

export const githubMapper: Mapper = {
  name: "github",
  accepts: (doc) => kindOf(doc) !== null,
  parse: (files) => read(files),
};
