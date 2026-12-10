import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { LIMIT, beyondtrustLive, tokenUrl } from "../src/beyondtrust-live.ts";
import { ReadOnlyClient } from "../src/http.ts";
import { pullSnapshot } from "../src/live.ts";
import { recordingFetch } from "./recording.ts";

// Contract test (ADR-002): the live Password Safe pull against a recording fake answering with
// core's fictional pages. Any other call fails the test.
const DIR = new URL("../../core/tests/fixtures/beyondtrust/", import.meta.url);
const page = (name: string) => JSON.parse(readFileSync(new URL(name, DIR), "utf8"));
const CONFIG = { host: "pws.contoso.example", clientId: "nhi-reader", clientSecret: "env:NHI_BT_SECRET" };
const NOW = new Date("2026-11-05T00:00:00Z");
const TOKEN = "fake-bt-token";
const API = "https://pws.contoso.example/BeyondTrust/api/public/v3";

const routes = (): Record<string, unknown> => ({
  [`POST ${tokenUrl(CONFIG)}`]: { access_token: TOKEN, token_type: "Bearer", expires_in: 3600, scope: "publicapi" },
  [`GET ${API}/ManagedSystems?limit=${LIMIT}&offset=0`]: page("managed-systems-1.json"),
  [`GET ${API}/ManagedSystems/87/ManagedAccounts`]: page("managed-accounts-87.json"),
  [`GET ${API}/ManagedSystems/88/ManagedAccounts`]: page("managed-accounts-88.json"),
});

test("a client-credentials pull lists managed systems, then each system's accounts, with the bearer on every call", async () => {
  const r = routes();
  const rec = recordingFetch(r);
  const { doc } = await pullSnapshot("beyondtrust:prod", CONFIG, NOW, { fetch: rec.fetch, env: { NHI_BT_SECRET: "fake-client-secret" } });
  assert.deepEqual(rec.unexpected, []);
  assert.deepEqual(rec.seen.map((s) => `${s.method} ${s.url}`), Object.keys(r));
  assert.equal(rec.seen[0].body, "grant_type=client_credentials&client_id=nhi-reader&client_secret=fake-client-secret");
  for (const s of rec.seen.slice(1)) assert.equal(s.headers.authorization, `Bearer ${TOKEN}`);
  assert.deepEqual(doc.identities.map((i) => i.id), ["beyondtrust:account/1042", "beyondtrust:account/2001", "beyondtrust:account/2002"]);
  const text = JSON.stringify(doc);
  for (const gone of [TOKEN, "fake-client-secret", "ops@contoso.example", "Local root"]) assert.ok(!text.includes(gone), gone);
});

test("credential, request, session and change paths, and other hosts, are refused", async () => {
  const client = new ReadOnlyClient(beyondtrustLive.policy(CONFIG), { fetch: recordingFetch({}).fetch });
  for (const path of ["ManagedAccounts/1042/Credentials", "Credentials/5", "Requests", "Sessions", "ManagedAccounts/1042/Credentials/Change"]) {
    await assert.rejects(client.get(`${API}/${path}`, {}), /credential-retrieval path/, path);
  }
  await assert.rejects(client.get("https://evil.example.com/BeyondTrust/api/public/v3/ManagedSystems", {}), /host not allowed/);
  assert.throws(() => beyondtrustLive.policy({ host: "pws.contoso.example/x", clientId: "a", clientSecret: "env:S" }), /host/);
});
