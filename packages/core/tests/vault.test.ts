import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { validateInventory, vaultMapper, type InputFile } from "../src/index.ts";

// Fictional Vault. Planted: AppRole `deploy-bot` holds `root` with a secret ID that never expires
// and can be used from anywhere; `pat-leaver` signs in through OIDC, a person, so isn't read.
const DIR = new URL("./fixtures/vault/", import.meta.url);
const files = (): InputFile[] => readdirSync(DIR).map((name) => ({ name, content: readFileSync(new URL(name, DIR), "utf8") }));

test("machine entities and AppRole roles with their secret IDs; people's entities are left out", () => {
  const ids = vaultMapper.parse(files());
  assert.deepEqual(ids.map((i) => [i.id, i.displayName, i.tags]), [
    ["vault:entity/6f1c0000-0000-4000-8000-000000000001", "billing-worker", ["auth:kubernetes"]],
    ["vault:approle/approle/deploy-bot", "approle/deploy-bot", ["auth:approle", "secret-id-cidrs:any"]],
    ["vault:approle/approle/report-job", "approle/report-job", ["auth:approle"]],
  ]);
  const [worker, bot, job] = ids;
  assert.deepEqual([worker.owner, worker.grants!.map((g) => g.permission)], [{ name: "dana@contoso.example" }, ["billing-read"]]);
  assert.deepEqual(bot.grants, [{ id: "policy/root", resource: "vault", permission: "root", access: "admin", usageKnown: false }]);
  assert.deepEqual(bot.credentials!.map((c) => [c.fingerprint, c.createdAt, c.expiresAt]), [
    ["84896a0c-0000-4000-8000-0000000000a1", "2024-01-15T00:00:00.000Z", null],
    ["84896a0c-0000-4000-8000-0000000000a2", "2026-11-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z"],
  ]);
  assert.deepEqual(job.credentials, []);
  assert.ok(!JSON.stringify(ids).includes("pat.leaver"), "alias names are never read");
  assert.equal(validateInventory({ schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities: ids }), null);
});

test("a page holding a secret ID is refused; a misnamed AppRole page too", () => {
  const leaked = { name: "approle-secret-ids-approle--x.json", content: JSON.stringify([{ secret_id_accessor: "a", secret_id: "fake-secret-id" }]) };
  assert.throws(() => vaultMapper.parse([leaked]), (e: Error) => /secret ID/.test(e.message) && !e.message.includes("fake-secret-id"));
  assert.throws(() => vaultMapper.parse([{ name: "role.json", content: JSON.stringify({ data: { token_policies: [], bind_secret_id: true } }) }]), /approle-role-/);
  for (const f of files()) assert.equal(vaultMapper.accepts(JSON.parse(f.content)), true, f.name);
});
