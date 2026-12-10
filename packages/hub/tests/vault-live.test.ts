import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ReadOnlyClient } from "../src/http.ts";
import { pullSnapshot } from "../src/live.ts";
import { vaultLive } from "../src/vault-live.ts";
import { recordingFetch } from "./recording.ts";

// Contract test (ADR-002): the live Vault pull against a recording fake answering with core's
// fictional pages. Any other call fails the test.
const DIR = new URL("../../core/tests/fixtures/vault/", import.meta.url);
const page = (name: string) => JSON.parse(readFileSync(new URL(name, DIR), "utf8"));
const CONFIG = { address: "https://vault.example.com:8200", token: "env:NHI_VAULT_TOKEN" };
const NOW = new Date("2026-11-05T00:00:00Z");
const TOKEN = "fake-vault-token";
const V = "https://vault.example.com:8200/v1";
const E1 = "6f1c0000-0000-4000-8000-000000000001";
const E2 = "6f1c0000-0000-4000-8000-000000000002";
const ids = page("approle-secret-ids-approle--deploy-bot.json") as { secret_id_accessor: string }[];

const routes = (): Record<string, unknown> => ({
  [`GET ${V}/identity/entity/id?list=true`]: { data: { keys: [E1, E2], key_info: {
    [E1]: { name: "billing-worker", aliases: [{ mount_type: "kubernetes" }] },
    [E2]: { name: "pat-leaver", aliases: [{ mount_type: "oidc" }] },
  } } },
  [`GET ${V}/identity/entity/id/${E1}`]: page(`entity-${E1}.json`),
  [`GET ${V}/sys/auth`]: { data: { "approle/": { type: "approle", accessor: "auth_approle_1a2b" }, "oidc/": { type: "oidc" } } },
  [`GET ${V}/auth/approle/role?list=true`]: { data: { keys: ["deploy-bot", "report-job"] } },
  [`GET ${V}/auth/approle/role/deploy-bot`]: page("approle-role-approle--deploy-bot.json"),
  [`GET ${V}/auth/approle/role/deploy-bot/secret-id?list=true`]: { data: { keys: ids.map((i) => i.secret_id_accessor) } },
  [`POST ${V}/auth/approle/role/deploy-bot/secret-id-accessor/lookup`]: { data: ids[0] },
  [`GET ${V}/auth/approle/role/report-job`]: page("approle-role-approle--report-job.json"),
  [`GET ${V}/auth/approle/role/report-job/secret-id?list=true`]: new Response('{"errors":[]}', { status: 404 }),
});

test("a pull reads machine entities only, finds AppRole mounts, and looks up each secret ID's accessor", async () => {
  const r = routes();
  const rec = recordingFetch(r);
  const { doc, warnings } = await pullSnapshot("vault:prod", CONFIG, NOW, { fetch: rec.fetch, env: { NHI_VAULT_TOKEN: TOKEN } });
  assert.deepEqual(rec.unexpected, []);
  assert.deepEqual(warnings, []);
  assert.ok(!rec.seen.some((s) => s.url.endsWith(E2)), "a person's entity is never read");
  for (const s of rec.seen) assert.equal(s.headers["x-vault-token"], TOKEN);
  assert.deepEqual(rec.seen.filter((s) => s.method === "POST").map((s) => JSON.parse(s.body!)), ids.map((i) => ({ secret_id_accessor: i.secret_id_accessor })));
  assert.deepEqual(doc.identities.map((i) => i.id), [`vault:entity/${E1}`, "vault:approle/approle/deploy-bot", "vault:approle/approle/report-job"]);
  assert.ok(!JSON.stringify(doc).includes(TOKEN) && !JSON.stringify(doc).includes("billing/billing-worker"), "no token, no alias names");
});

test("role IDs, secret values, minted credentials and other hosts are refused; only the lookup may POST", async () => {
  const client = new ReadOnlyClient(vaultLive.policy(CONFIG), { fetch: recordingFetch({}).fetch });
  for (const path of ["auth/approle/role/deploy-bot/role-id", "secret/data/app", "aws/creds/deploy", "sys/wrapping/unwrap", "auth/token/create"]) {
    await assert.rejects(client.get(`${V}/${path}`, {}), /credential-retrieval path/, path);
  }
  await assert.rejects(client.post(`${V}/auth/approle/role/deploy-bot/secret-id`, "{}"), /not a listed read/);
  await assert.rejects(client.get("https://evil.example.com/v1/sys/auth", {}), /host not allowed/);
  for (const bad of [{ ...CONFIG, address: "http://vault.example.com" }, { ...CONFIG, address: "https://vault.example.com/v1" }, { ...CONFIG, approleMounts: ["a/b"] }]) {
    assert.throws(() => vaultLive.policy(bad), /vault config/);
  }
});
