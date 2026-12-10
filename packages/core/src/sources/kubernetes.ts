// Kubernetes import: one cluster's service accounts and what RBAC grants them, as the API server
// returns its lists, one file per page:
//   serviceaccounts-<n>.json        GET /api/v1/serviceaccounts                      (ServiceAccountList)
//   clusterrolebindings-<n>.json    GET /apis/rbac.authorization.k8s.io/v1/clusterrolebindings
//   rolebindings-<n>.json           GET /apis/rbac.authorization.k8s.io/v1/rolebindings
//   clusterroles-<n>.json, roles-<n>.json   the roles the bindings name, to grade them
//   token-secrets-<n>.json          GET /api/v1/secrets?fieldSelector=type=kubernetes.io/service-account-token
//                                   with Accept: application/json;as=PartialObjectMetadataList;g=meta.k8s.io;v=v1
// Shapes from kubernetes.io/docs/reference (api-concepts, labels-annotations-taints; read
// 2026-12-10). A secrets page that isn't metadata only (it has `data`) is refused.
//
// Each service account is a service-account identity; each binding that names it, directly or
// through the system:serviceaccounts groups, is a grant graded from its role's rules. A legacy
// token Secret is a credential that never expires, with the day the control plane last saw it
// used (kubernetes.io/legacy-token-last-used) and, once invalidated, that day as revokedAt.
// Projected tokens are short-lived and recorded nowhere, so a service account's own use isn't
// known. A namespace's `default` account with nothing bound and no token is left out.
import { InventoryError, readJson } from "../json.ts";
import type { Mapper } from "../mapper.ts";
import type { Access, Credential, Grant, Identity, InputFile } from "../types.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const meta = (o: Obj) => (isObj(o.metadata) ? o.metadata : {});

const LIST_KINDS = ["ServiceAccountList", "ClusterRoleBindingList", "RoleBindingList", "ClusterRoleList", "RoleList", "PartialObjectMetadataList"] as const;
type ListKind = (typeof LIST_KINDS)[number];
const kindOf = (doc: unknown): ListKind | null =>
  isObj(doc) && Array.isArray(doc.items) && (LIST_KINDS as readonly string[]).includes(str(doc.kind)) ? (doc.kind as ListKind) : null;

const LAST_USED = "kubernetes.io/legacy-token-last-used";
const INVALID = "kubernetes.io/legacy-token-invalid-since";
const SA_NAME = "kubernetes.io/service-account.name";
const WRITE_VERBS = new Set(["create", "update", "patch", "delete", "deletecollection", "*", "escalate", "bind", "impersonate"]);
const day = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00.000Z` : undefined);

/** admin: any verb on any resource (cluster-admin's shape); write: a verb that changes state; else read. */
function grade(rules: unknown): Access {
  const rs = (Array.isArray(rules) ? rules : []).filter(isObj);
  const has = (r: Obj, k: string, v: string) => Array.isArray(r[k]) && (r[k] as unknown[]).includes(v);
  if (rs.some((r) => has(r, "verbs", "*") && has(r, "resources", "*"))) return "admin";
  if (rs.some((r) => Array.isArray(r.verbs) && (r.verbs as unknown[]).some((v) => WRITE_VERBS.has(str(v))))) return "write";
  return "read";
}

function read(files: InputFile[]): Identity[] {
  const by = new Map<ListKind, Obj[]>();
  for (const f of files) {
    const doc = readJson(f);
    const kind = kindOf(doc);
    if (!kind) continue;
    const items = ((doc as Obj).items as unknown[]).filter(isObj);
    if (kind === "PartialObjectMetadataList" && items.some((i) => "data" in i || "stringData" in i)) {
      throw new InventoryError(`${f.name}: a secrets page holds secret data; list secrets metadata only (PartialObjectMetadataList), and delete this file`);
    }
    by.set(kind, [...(by.get(kind) ?? []), ...items]);
  }
  const roles = new Map<string, unknown>();
  for (const r of by.get("ClusterRoleList") ?? []) roles.set(`ClusterRole//${str(meta(r).name)}`, r.rules);
  for (const r of by.get("RoleList") ?? []) roles.set(`Role/${str(meta(r).namespace)}/${str(meta(r).name)}`, r.rules);

  const grants = new Map<string, Grant[]>();
  const bindings = [...(by.get("ClusterRoleBindingList") ?? []).map((b) => ({ b, ns: "" })), ...(by.get("RoleBindingList") ?? []).map((b) => ({ b, ns: str(meta(b).namespace) }))];
  const sas = (by.get("ServiceAccountList") ?? []).map((s) => ({ ns: str(meta(s).namespace), name: str(meta(s).name), s }));
  for (const { b, ns } of bindings) {
    const ref = isObj(b.roleRef) ? b.roleRef : {};
    const roleKey = ref.kind === "ClusterRole" ? `ClusterRole//${str(ref.name)}` : `Role/${ns}/${str(ref.name)}`;
    const rules = roles.get(roleKey);
    const access = str(ref.name) === "cluster-admin" && ref.kind === "ClusterRole" ? "admin" : rules !== undefined ? grade(rules) : undefined;
    const grant: Grant = {
      id: `${ns ? `RoleBinding/${ns}` : "ClusterRoleBinding"}/${str(meta(b).name)}`,
      resource: ns ? `kubernetes:namespace/${ns}` : "kubernetes:cluster",
      permission: `${str(ref.kind)}/${str(ref.name)}`,
      ...(access && { access }),
      usageKnown: false,
    };
    for (const sub of (Array.isArray(b.subjects) ? b.subjects : []).filter(isObj)) {
      const targets = sub.kind === "ServiceAccount" ? sas.filter((a) => a.name === str(sub.name) && a.ns === (str(sub.namespace) || ns))
        : sub.kind === "Group" && sub.name === "system:serviceaccounts" ? sas
        : sub.kind === "Group" && str(sub.name).startsWith("system:serviceaccounts:") ? sas.filter((a) => a.ns === str(sub.name).slice("system:serviceaccounts:".length))
        : [];
      for (const t of targets) grants.set(`${t.ns}/${t.name}`, [...(grants.get(`${t.ns}/${t.name}`) ?? []), grant]);
    }
  }

  const tokens = new Map<string, Credential[]>();
  for (const s of by.get("PartialObjectMetadataList") ?? []) {
    const m = meta(s);
    const labels = isObj(m.labels) ? m.labels : {};
    const ann = isObj(m.annotations) ? m.annotations : {};
    const owner = `${str(m.namespace)}/${str(ann[SA_NAME])}`;
    if (!ann[SA_NAME]) continue;
    const lastUsedAt = day(str(labels[LAST_USED]));
    const revokedAt = day(str(labels[INVALID]));
    const createdAt = str(m.creationTimestamp) ? new Date(str(m.creationTimestamp)).toISOString() : undefined;
    tokens.set(owner, [...(tokens.get(owner) ?? []), {
      id: `secret/${str(m.namespace)}/${str(m.name)}`, type: "api-key", location: "platform", ...(str(m.uid) && { fingerprint: str(m.uid) }),
      ...(createdAt && { createdAt }), expiresAt: null, ...(lastUsedAt && { lastUsedAt }), ...(revokedAt && { revokedAt }),
    }]);
  }

  return sas.flatMap(({ ns, name, s }): Identity[] => {
    const g = grants.get(`${ns}/${name}`) ?? [];
    const c = tokens.get(`${ns}/${name}`) ?? [];
    if (name === "default" && !g.length && !c.length) return [];
    const createdAt = str(meta(s).creationTimestamp) ? new Date(str(meta(s).creationTimestamp)).toISOString() : undefined;
    return [{
      id: `kubernetes:sa/${ns}/${name}`,
      kind: "service-account",
      platform: "kubernetes",
      displayName: `${ns}/${name}`,
      status: "active",
      ...(createdAt && { createdAt }),
      credentials: c,
      grants: g,
      tags: [`namespace:${ns}`, ...(s.automountServiceAccountToken === false ? ["automount:false"] : [])],
      usageLevel: "none",
    }];
  });
}

export const kubernetesMapper: Mapper = {
  name: "kubernetes",
  accepts: (doc) => kindOf(doc) !== null,
  parse: (files) => read(files),
};
