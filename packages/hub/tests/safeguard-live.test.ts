import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ACCOUNT_FIELDS, REGISTRATION_FIELDS, RETRIEVABLE_FIELDS, loginUrl, rstsUrl } from "../src/safeguard-live.ts";
import { pullSnapshot } from "../src/live.ts";
import { recordingFetch } from "./recording.ts";

// Contract test (ADR-002): the live Safeguard pull against a recording fake answering with core's
// fictional pages. Every GET carries a fields= allowlist; any other call fails the test.
const DIR = new URL("../../core/tests/fixtures/safeguard/", import.meta.url);
const page = (name: string) => JSON.parse(readFileSync(new URL(name, DIR), "utf8"));
const A = "spp.example.com";
const B = `https://${A}/service/core/v4`;
const NOW = new Date("2026-11-05T00:00:00Z");
const TOKEN = "fake-safeguard-user-token";
const q = (fields: string, p: number) => `?fields=${fields}&page=${p}&limit=100`;

const routes = (): Record<string, unknown> => ({
  [`GET ${B}/AssetAccounts${q(ACCOUNT_FIELDS, 0)}`]: page("asset-accounts-1.json"),
  [`GET ${B}/AssetAccounts${q(ACCOUNT_FIELDS, 1)}`]: page("asset-accounts-2.json"),
  [`GET ${B}/AssetAccounts${q(ACCOUNT_FIELDS, 2)}`]: [],
  [`GET ${B}/A2ARegistrations${q(REGISTRATION_FIELDS, 0)}`]: page("a2a-registrations-1.json"),
  [`GET ${B}/A2ARegistrations${q(REGISTRATION_FIELDS, 1)}`]: [],
  [`GET ${B}/A2ARegistrations/7/RetrievableAccounts${q(RETRIEVABLE_FIELDS, 0)}`]: page("retrievable-accounts-7-1.json"),
  [`GET ${B}/A2ARegistrations/7/RetrievableAccounts${q(RETRIEVABLE_FIELDS, 1)}`]: [],
  [`GET ${B}/A2ARegistrations/8/RetrievableAccounts${q(RETRIEVABLE_FIELDS, 0)}`]: page("retrievable-accounts-8-1.json"),
  [`GET ${B}/A2ARegistrations/8/RetrievableAccounts${q(RETRIEVABLE_FIELDS, 1)}`]: [],
});

test("a token-reference pull makes exactly the recorded GETs, each with a fields= allowlist", async () => {
  const r = routes();
  const rec = recordingFetch(r);
  const { doc } = await pullSnapshot("safeguard:prod", { appliance: A, accessToken: "env:NHI_SPP_TOKEN" }, NOW, { fetch: rec.fetch, env: { NHI_SPP_TOKEN: TOKEN } });
  assert.deepEqual(rec.unexpected, []);
  assert.deepEqual(rec.seen.map((s) => `${s.method} ${s.url}`).sort(), Object.keys(r).sort());
  for (const s of rec.seen) {
    assert.match(s.url, /\?fields=/);
    assert.equal(s.headers.authorization, `Bearer ${TOKEN}`);
  }
  assert.deepEqual(doc.identities.map((i) => i.id).sort(), ["safeguard:a2a/7", "safeguard:a2a/8", "safeguard:account/101", "safeguard:account/102", "safeguard:account/103"]);
  assert.ok(!JSON.stringify(doc).includes(TOKEN));
});

test("a username login goes rSTS, then LoginResponse, both listed read POSTs", async () => {
  const rec = recordingFetch({
    ...routes(),
    [`POST ${rstsUrl(A)}`]: { access_token: "fake-sts-token" },
    [`POST ${loginUrl(A)}`]: { Status: "Success", UserToken: TOKEN },
  });
  await pullSnapshot("safeguard:prod", { appliance: A, username: "inventory-reader", password: "env:NHI_SPP_PASSWORD" }, NOW, {
    fetch: rec.fetch, env: { NHI_SPP_PASSWORD: "fake-password" },
  });
  assert.deepEqual(rec.unexpected, []);
  const [sts, login] = rec.seen;
  assert.deepEqual(JSON.parse(sts.body!), { grant_type: "password", username: "inventory-reader", password: "fake-password", scope: "rsts:sts:primaryproviderid:local" });
  assert.deepEqual(JSON.parse(login.body!), { StsAccessToken: "fake-sts-token" });
});

test("an appliance that ignores fields= and sends an ApiKey stops the sync before anything is written", async () => {
  const r = routes();
  r[`GET ${B}/A2ARegistrations/7/RetrievableAccounts${q(RETRIEVABLE_FIELDS, 0)}`] = [{ AccountId: 101, AccountName: "svc-sql", ApiKey: "fake-live-api-key-value" }];
  const rec = recordingFetch(r);
  await assert.rejects(
    pullSnapshot("safeguard:prod", { appliance: A, accessToken: "env:T" }, NOW, { fetch: rec.fetch, env: { T: TOKEN } }),
    (e: Error) => /holds an ApiKey/.test(e.message) && !e.message.includes("fake-live-api-key-value"),
  );
});

test("credential-retrieval paths are refused even if a connector asked for them", async () => {
  const { safeguardLive } = await import("../src/safeguard-live.ts");
  const policy = safeguardLive.policy({ appliance: A, accessToken: "env:T" });
  for (const path of ["/service/a2a/v4/Credentials", "/service/core/v4/A2ARegistrations/7/RetrievableAccounts/101/ApiKey", "/service/core/v4/AccessRequests/5/CheckOutPassword", "/service/core/v4/AssetAccounts/101/Password"]) {
    assert.ok(policy.denyPaths.some((re) => re.test(path)), path);
  }
  assert.throws(() => safeguardLive.policy({ appliance: "spp.example.com/x", accessToken: "env:T" }), /appliance/);
  assert.throws(() => safeguardLive.policy({ appliance: A }), /accessToken, or username and password/);
});
