import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { kubernetesMapper, validateInventory, type InputFile } from "../src/index.ts";

// Fictional cluster. Planted: `ci-deployer` is cluster-admin with a legacy token that never
// expires, still in use; `build-robot`'s legacy token was invalidated in 2023; every billing
// account can view through a group binding.
const DIR = new URL("./fixtures/kubernetes/", import.meta.url);
const files = (): InputFile[] => readdirSync(DIR).map((name) => ({ name, content: readFileSync(new URL(name, DIR), "utf8") }));

test("service accounts with their RBAC grants, graded, and legacy tokens with their last use", () => {
  const ids = kubernetesMapper.parse(files());
  const by = Object.fromEntries(ids.map((i) => [i.id, i]));
  assert.deepEqual(Object.keys(by), ["kubernetes:sa/billing/default", "kubernetes:sa/billing/invoice-api", "kubernetes:sa/kube-system/ci-deployer", "kubernetes:sa/default/build-robot"]);
  assert.deepEqual(by["kubernetes:sa/kube-system/ci-deployer"].grants, [{ id: "ClusterRoleBinding/ci-deployer-admin", resource: "kubernetes:cluster", permission: "ClusterRole/cluster-admin", access: "admin", usageKnown: false }]);
  assert.deepEqual(by["kubernetes:sa/billing/invoice-api"].grants!.map((g) => [g.resource, g.permission, g.access]), [
    ["kubernetes:cluster", "ClusterRole/view", "read"], ["kubernetes:namespace/billing", "Role/secret-writer", "write"],
  ]);
  assert.deepEqual(by["kubernetes:sa/billing/invoice-api"].tags, ["namespace:billing", "automount:false"]);
  assert.deepEqual(by["kubernetes:sa/kube-system/ci-deployer"].credentials, [{
    id: "secret/kube-system/ci-deployer-token", type: "api-key", location: "platform", fingerprint: "5e000000-0000-4000-8000-000000000001",
    createdAt: "2023-03-01T00:00:00.000Z", expiresAt: null, lastUsedAt: "2026-11-02T00:00:00.000Z",
  }]);
  assert.equal(by["kubernetes:sa/default/build-robot"].credentials![0].revokedAt, "2023-10-25T00:00:00.000Z");
  assert.equal(validateInventory({ schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities: ids }), null);
});

test("a default account with nothing bound is left out; a secrets page with data is refused", () => {
  const sa = { name: "sa.json", content: JSON.stringify({ kind: "ServiceAccountList", items: [{ metadata: { name: "default", namespace: "quiet" } }] }) };
  assert.deepEqual(kubernetesMapper.parse([sa]), []);
  const leak = { name: "token-secrets-1.json", content: JSON.stringify({ kind: "PartialObjectMetadataList", items: [{ metadata: { name: "x" }, data: { token: "ZmFrZS10b2tlbg==" } }] }) };
  assert.throws(() => kubernetesMapper.parse([leak]), (e: Error) => /secret data/.test(e.message) && !e.message.includes("ZmFrZS10b2tlbg"));
  for (const f of files()) assert.equal(kubernetesMapper.accepts(JSON.parse(f.content)), true, f.name);
});
