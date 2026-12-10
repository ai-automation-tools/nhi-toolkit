import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { LIMIT, accountsUrl, cyberarkLive, tokenUrl } from "../src/cyberark-live.ts";
import { ReadOnlyClient } from "../src/http.ts";
import { pullSnapshot } from "../src/live.ts";
import { recordingFetch } from "./recording.ts";

// Contract test (ADR-002): the live Privilege Cloud pull against a recording fake answering with
// core's fictional Accounts pages. Any other call fails the test.
const DIR = new URL("../../core/tests/fixtures/cyberark/", import.meta.url);
const page = (name: string) => JSON.parse(readFileSync(new URL(name, DIR), "utf8"));
const CONFIG = { identityTenant: "abc1234", subdomain: "contoso", clientId: "nhi-reader@cyberark.cloud.1234", clientSecret: "env:NHI_CYBERARK_SECRET" };
const NOW = new Date("2026-11-05T00:00:00Z");
const TOKEN = "fake-platform-token";
const A = accountsUrl(CONFIG);

const routes = (): Record<string, unknown> => ({
  [`POST ${tokenUrl(CONFIG)}`]: { access_token: TOKEN, token_type: "Bearer", expires_in: 900 },
  [`GET ${A}?offset=0&limit=${LIMIT}`]: page("accounts-1.json"),
  [`GET ${A}?offset=2&limit=2`]: page("accounts-2.json"),
});

test("a client-credentials pull gets a platform token, then follows nextLink on its own host", async () => {
  const r = routes();
  const rec = recordingFetch(r);
  const { doc } = await pullSnapshot("cyberark:prod", CONFIG, NOW, { fetch: rec.fetch, env: { NHI_CYBERARK_SECRET: "fake-client-secret" } });
  assert.deepEqual(rec.unexpected, []);
  assert.deepEqual(rec.seen.map((s) => `${s.method} ${s.url}`), Object.keys(r));
  assert.equal(rec.seen[0].body, "grant_type=client_credentials&client_id=nhi-reader%40cyberark.cloud.1234&client_secret=fake-client-secret");
  for (const s of rec.seen.slice(1)) assert.equal(s.headers.authorization, `Bearer ${TOKEN}`);
  assert.deepEqual(doc.identities.map((i) => i.id), ["cyberark:account/12_1", "cyberark:account/12_2", "cyberark:account/14_7"]);
  assert.ok(!JSON.stringify(doc).includes(TOKEN) && !JSON.stringify(doc).includes("fake-client-secret"));
});

test("a token reference skips the token endpoint", async () => {
  const r = routes();
  delete r[`POST ${tokenUrl(CONFIG)}`];
  const rec = recordingFetch(r);
  await pullSnapshot("cyberark:prod", { identityTenant: "abc1234", subdomain: "contoso", accessToken: "env:T" }, NOW, { fetch: rec.fetch, env: { T: TOKEN } });
  assert.deepEqual(rec.unexpected, []);
  assert.equal(rec.seen.length, 2);
});

test("a tenant that returns a password in the list stops the sync", async () => {
  const r = routes();
  r[`GET ${A}?offset=2&limit=2`] = { value: [{ id: "14_7", safeName: "Linux-Root", userName: "root", address: "db01.example.com", password: "fake-live-password" }] };
  const rec = recordingFetch(r);
  await assert.rejects(
    pullSnapshot("cyberark:prod", CONFIG, NOW, { fetch: rec.fetch, env: { NHI_CYBERARK_SECRET: "s" } }),
    (e: Error) => /holds a secret value/.test(e.message) && !e.message.includes("fake-live-password"),
  );
});

test("secret retrieval and rotation paths, and other hosts, are refused", async () => {
  const client = new ReadOnlyClient(cyberarkLive.policy(CONFIG), { fetch: recordingFetch({}).fetch });
  for (const path of ["Accounts/12_1/Password/Retrieve", "Accounts/12_1/secret/versions", "Accounts/12_1/CheckIn", "Accounts/12_1/Change"]) {
    await assert.rejects(client.get(`https://contoso.privilegecloud.cyberark.cloud/PasswordVault/API/${path}`, {}), /credential-retrieval path/);
  }
  await assert.rejects(client.get("https://evil.example.com/PasswordVault/API/Accounts", {}), /host not allowed/);
  assert.throws(() => cyberarkLive.policy({ identityTenant: "abc1234", subdomain: "contoso.evil" }), /subdomain/);
});
