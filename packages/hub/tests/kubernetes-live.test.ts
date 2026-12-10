import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ReadOnlyClient } from "../src/http.ts";
import { LIMIT, TOKEN_SECRETS, kubernetesLive } from "../src/kubernetes-live.ts";
import { pullSnapshot } from "../src/live.ts";
import { recordingFetch } from "./recording.ts";

// Contract test (ADR-002): the live Kubernetes pull against a recording fake answering with core's
// fictional lists. Any other call fails the test.
const DIR = new URL("../../core/tests/fixtures/kubernetes/", import.meta.url);
const page = (name: string) => JSON.parse(readFileSync(new URL(name, DIR), "utf8"));
const CONFIG = { server: "https://k8s.contoso.example:6443", token: "env:NHI_K8S_TOKEN" };
const NOW = new Date("2026-11-05T00:00:00Z");
const TOKEN = "fake-k8s-token";
const S = "https://k8s.contoso.example:6443";
const R = `${S}/apis/rbac.authorization.k8s.io/v1`;
const L = `limit=${LIMIT}`;
const secrets = () => {
  const d = page("token-secrets-1.json");
  d.items[0].metadata.annotations["kubectl.kubernetes.io/last-applied-configuration"] = "{\"data\":{\"token\":\"ZmFrZS1sYXN0LWFwcGxpZWQ=\"}}";
  return d;
};

const routes = (): Record<string, unknown> => ({
  [`GET ${S}/api/v1/serviceaccounts?${L}`]: { ...page("serviceaccounts-1.json"), metadata: { continue: "c2" } },
  [`GET ${S}/api/v1/serviceaccounts?${L}&continue=c2`]: { kind: "ServiceAccountList", metadata: {}, items: [] },
  [`GET ${R}/clusterrolebindings?${L}`]: page("clusterrolebindings-1.json"),
  [`GET ${R}/rolebindings?${L}`]: page("rolebindings-1.json"),
  [`GET ${R}/clusterroles?${L}`]: page("clusterroles-1.json"),
  [`GET ${R}/roles?${L}`]: page("roles-1.json"),
  [`GET ${S}${TOKEN_SECRETS}&${L}`]: secrets(),
});

test("a pull pages every list by continue, and lists token secrets as metadata only, keeping only the account name", async () => {
  const r = routes();
  const rec = recordingFetch(r);
  const { doc, warnings } = await pullSnapshot("kubernetes:prod", CONFIG, NOW, { fetch: rec.fetch, env: { NHI_K8S_TOKEN: TOKEN } });
  assert.deepEqual(rec.unexpected, []);
  assert.deepEqual(warnings, []);
  assert.deepEqual(rec.seen.map((s) => `${s.method} ${s.url}`), Object.keys(r));
  assert.match(rec.seen.at(-1)!.headers.accept, /as=PartialObjectMetadataList/);
  assert.equal(doc.identities.length, 4);
  const text = JSON.stringify(doc);
  for (const gone of [TOKEN, "ZmFrZS1sYXN0LWFwcGxpZWQ", "last-applied"]) assert.ok(!text.includes(gone), gone);
});

test("a secrets answer that isn't metadata only stops the sync; a token that can't list secrets goes on with a note", async () => {
  const r = routes();
  r[`GET ${S}${TOKEN_SECRETS}&${L}`] = { kind: "SecretList", items: [{ metadata: { name: "x" }, data: { token: "ZmFrZS1kYXRh" } }] };
  await assert.rejects(pullSnapshot("kubernetes:prod", CONFIG, NOW, { fetch: recordingFetch(r).fetch, env: { NHI_K8S_TOKEN: TOKEN } }), (e: Error) => /metadata only/.test(e.message) && !e.message.includes("ZmFrZS1kYXRh"));
  r[`GET ${S}${TOKEN_SECRETS}&${L}`] = new Response("{}", { status: 403 });
  const { warnings } = await pullSnapshot("kubernetes:prod", CONFIG, NOW, { fetch: recordingFetch(r).fetch, env: { NHI_K8S_TOKEN: TOKEN } });
  assert.match(warnings[0], /skipped legacy token secrets/);
});

test("a single secret, a namespace's secrets, token minting and other hosts are refused", async () => {
  const client = new ReadOnlyClient(kubernetesLive.policy(CONFIG), { fetch: recordingFetch({}).fetch });
  for (const path of ["api/v1/namespaces/billing/secrets", "api/v1/namespaces/billing/secrets/db", "api/v1/namespaces/billing/configmaps", "api/v1/namespaces/b/serviceaccounts/x/token"]) {
    await assert.rejects(client.get(`${S}/${path}`, {}), /credential-retrieval path/, path);
  }
  await assert.rejects(client.get("https://evil.example.com/api/v1/serviceaccounts", {}), /host not allowed/);
  assert.throws(() => kubernetesLive.policy({ ...CONFIG, server: "http://k8s.contoso.example" }), /server/);
});
