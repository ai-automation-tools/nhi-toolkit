import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { gcpMapper, roleAccess, validateInventory, type InputFile } from "../src/index.ts";

// Fictional project contoso-prod. Planted: `legacy-deployer` holds roles/owner and a key that
// never expires, and Policy Analyzer saw neither it nor its key authenticate in 266 days.
const DIR = new URL("./fixtures/gcp/", import.meta.url);
const files = (): InputFile[] => readdirSync(DIR).map((name) => ({ name, content: readFileSync(new URL(name, DIR), "utf8") }));
const SA = (n: string) => `gcp:serviceAccount/${n}@contoso-prod.iam.gserviceaccount.com`;

test("service accounts, their roles, keys and Policy Analyzer's last authentication", () => {
  const ids = gcpMapper.parse(files());
  assert.deepEqual(ids.map((i) => [i.id, i.displayName, i.status, i.lastUsedAt, i.usageLevel]), [
    [SA("svc-billing"), "Billing export", "active", "2026-11-02T07:00:00.000Z", "per-identity"],
    [SA("legacy-deployer"), "Legacy deployer", "active", null, "per-identity"],
    [SA("old-etl"), "old-etl@contoso-prod.iam.gserviceaccount.com", "disabled", undefined, "none"],
  ]);
  const [billing, deployer, etl] = ids;
  // Used recently: per-role use is unknown. Never used: every role judged over the observed 266 days.
  assert.deepEqual(billing.grants!.map((g) => [g.permission, g.access, g.usageKnown]), [
    ["roles/bigquery.dataEditor", "write", false], ["roles/storage.objectViewer", "read", false],
    ["roles/compute.viewer", "read", false], ["roles/storage.objectAdmin", "admin", false],
  ]);
  // Cloud Asset search: roles on a folder and a bucket; the project-level result is skipped.
  assert.deepEqual(billing.grants!.slice(2).map((g) => [g.id, g.resource]), [
    ["folders/200000000002/roles/compute.viewer", "gcp:folders/200000000002"],
    ["storage.googleapis.com/projects/_/buckets/contoso-invoices/roles/storage.objectAdmin", "gcp:storage.googleapis.com/projects/_/buckets/contoso-invoices"],
  ]);
  assert.deepEqual(etl.grants!.map((g) => [g.id, g.access]), [["contoso-prod/roles/storage.objectViewer", "read"], ["organizations/100000000001/roles/resourcemanager.organizationAdmin", "admin"]]);
  assert.deepEqual(deployer.grants, [{ id: "contoso-prod/roles/owner", resource: "gcp:projects/contoso-prod", permission: "roles/owner", access: "admin", lastUsedAt: null, usageKnown: true, observationDays: 266 }]);
  assert.equal(etl.grants![0].usageKnown, false);
  // The disabled key is dropped; the live one never expires and was never used.
  assert.deepEqual(deployer.credentials, [{ id: "key/0a1b2c3d4e5f60718293a4b5c6d7e8f901234567", type: "other", location: "platform", createdAt: "2023-02-01T10:00:00.000Z", lastUsedAt: null, managedBy: "user" }]);
  assert.deepEqual(billing.correlationKeys, ["email:svc-billing@contoso-prod.iam.gserviceaccount.com"]);
  assert.ok(!JSON.stringify(ids).includes("dana.owner"), "people in the policy are never read");
  const doc = { schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities: ids };
  assert.equal(validateInventory(doc), null);
});

test("roles are graded by name", () => {
  assert.deepEqual(["roles/owner", "roles/editor", "roles/viewer", "roles/iam.serviceAccountAdmin", "roles/run.invoker", "roles/logging.viewer", "roles/iam.serviceAccountTokenCreator", "roles/cloudsql.client"].map(roleAccess),
    ["admin", "write", "read", "admin", "write", "read", "write", undefined]);
});

test("a key page with private key data, or a policy page that doesn't name its project, is refused", () => {
  const key = { name: "projects/p1234/serviceAccounts/a@p1234.iam.gserviceaccount.com/keys/k1", privateKeyData: "fake" };
  assert.throws(() => gcpMapper.parse([{ name: "keys.json", content: JSON.stringify({ keys: [key] }) }]), /private key/);
  assert.throws(() => gcpMapper.parse([{ name: "policy.json", content: JSON.stringify({ bindings: [] }) }]), /iam-policy-<project>\.json/);
  assert.equal(gcpMapper.accepts({}), true);
  assert.equal(gcpMapper.accepts({ value: [] }), false);
});
