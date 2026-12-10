// Kubernetes, live: the lists core's kubernetes mapper reads, pulled read-only from one cluster's
// API server. Built from kubernetes.io/docs/reference (read 2026-12-10) with fictional fixtures;
// doc-built until run against a cluster its user owns.
//
// Config: { "server": "https://k8s.contoso.example:6443", "token": "cmd:kubectl create token nhi-reader -n nhi --duration=10m" }
// A private cluster CA goes in NODE_EXTRA_CA_CERTS; TLS is never turned off. The token's account
// needs only this ClusterRole:
//   rules:
//   - { apiGroups: [""], resources: ["serviceaccounts"], verbs: ["list"] }
//   - { apiGroups: ["rbac.authorization.k8s.io"], resources: ["clusterroles", "roles", "clusterrolebindings", "rolebindings"], verbs: ["list"] }
//   - { apiGroups: [""], resources: ["secrets"], verbs: ["list"] }   # optional: legacy tokens, read as metadata only
// Secrets are listed only with the metadata-only Accept header; an answer holding `data` stops the
// sync. Annotations other than the service account's name never leave the pull (kubectl's
// last-applied-configuration can hold a secret's data).
import { InventoryError, type InputFile } from "@nhi-toolkit/core";
import { optional, type HttpPolicy, type ReadOnlyClient } from "./http.ts";
import type { InstanceConfig, LiveSource } from "./live.ts";

export const LIMIT = 500;
const MAX_PAGES = 1000;
const RBAC = "/apis/rbac.authorization.k8s.io/v1";
export const TOKEN_SECRETS = "/api/v1/secrets?fieldSelector=type%3Dkubernetes.io%2Fservice-account-token";
const METADATA = "application/json;as=PartialObjectMetadataList;g=meta.k8s.io;v=v1";
const SA_NAME = "kubernetes.io/service-account.name";

function server(config: InstanceConfig): { url: string; host: string } {
  const u = typeof config.server === "string" && URL.canParse(config.server) ? new URL(config.server) : null;
  if (!u || u.protocol !== "https:" || (u.pathname !== "/" && u.pathname !== "") || u.search || u.username) {
    throw new InventoryError("kubernetes config: server is the API server's https://<host>[:port]");
  }
  return { url: u.origin, host: u.hostname };
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** Every page of a list, by `continue`; each page is kept as the server sent it, after `keep`. */
async function pages(client: ReadOnlyClient, url: string, h: Record<string, string>, name: string, keep: (d: Obj) => Obj = (d) => d): Promise<InputFile[]> {
  const out: InputFile[] = [];
  let cont = "";
  for (let n = 1; ; n++) {
    if (n > MAX_PAGES) throw new InventoryError(`kubernetes: more than ${MAX_PAGES} pages of ${name}`);
    const d = (await client.get(`${url}${url.includes("?") ? "&" : "?"}limit=${LIMIT}${cont ? `&continue=${encodeURIComponent(cont)}` : ""}`, h)) as Obj;
    if (!Array.isArray(d?.items)) throw new InventoryError(`kubernetes: ${name} didn't answer with a list`);
    out.push({ name: `${name}-${n}.json`, content: JSON.stringify(keep(d)) });
    cont = isObj(d.metadata) && typeof d.metadata.continue === "string" ? d.metadata.continue : "";
    if (!cont) return out;
  }
}

/** Metadata only, and only what the mapper reads. */
function tokenMeta(d: Obj): Obj {
  if (d.kind !== "PartialObjectMetadataList") throw new InventoryError("kubernetes: the secrets list wasn't metadata only; nothing was kept");
  const items = (d.items as unknown[]).filter(isObj);
  if (items.some((i) => "data" in i || "stringData" in i)) throw new InventoryError("kubernetes: the secrets list held secret data; nothing was kept");
  return {
    kind: d.kind, apiVersion: d.apiVersion, metadata: { continue: isObj(d.metadata) ? d.metadata.continue : undefined },
    items: items.map((i) => {
      const m = isObj(i.metadata) ? i.metadata : {};
      const ann = isObj(m.annotations) ? m.annotations : {};
      return { kind: i.kind, metadata: { name: m.name, namespace: m.namespace, uid: m.uid, creationTimestamp: m.creationTimestamp, labels: m.labels, annotations: ann[SA_NAME] ? { [SA_NAME]: ann[SA_NAME] } : {} } };
    }),
  };
}

export const kubernetesLive: LiveSource = {
  policy(config): HttpPolicy {
    const s = server(config);
    if (config.token === undefined) throw new InventoryError("kubernetes config: token (e.g. \"cmd:kubectl create token …\") is required");
    // A single Secret, a namespace's secrets, configmaps, and token minting are never asked for.
    return { hosts: [s.host], readPosts: [], denyPaths: [/\/namespaces\/[^/]+\/secrets/, /\/configmaps/, /\/serviceaccounts\/[^/]+\/token$/, /\/secrets\/[^/]+$/] };
  },

  async pull(client, config, secret, warn) {
    const base = server(config).url;
    const h = { authorization: `Bearer ${await secret(String(config.token))}`, accept: "application/json" };
    const out: InputFile[] = [
      ...await pages(client, `${base}/api/v1/serviceaccounts`, h, "serviceaccounts"),
      ...await pages(client, `${base}${RBAC}/clusterrolebindings`, h, "clusterrolebindings"),
      ...await pages(client, `${base}${RBAC}/rolebindings`, h, "rolebindings"),
      ...await pages(client, `${base}${RBAC}/clusterroles`, h, "clusterroles"),
      ...await pages(client, `${base}${RBAC}/roles`, h, "roles"),
    ];
    out.push(...await optional(warn, "Kubernetes", "legacy token secrets", "list on secrets", () =>
      pages(client, `${base}${TOKEN_SECRETS}`, { ...h, accept: METADATA }, "token-secrets", tokenMeta)));
    return out;
  },
};
