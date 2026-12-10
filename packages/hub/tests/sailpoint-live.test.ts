import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ReadOnlyClient } from "../src/http.ts";
import { pullSnapshot } from "../src/live.ts";
import { LIMIT, apiUrl, sailpointLive, tokenUrl } from "../src/sailpoint-live.ts";
import { recordingFetch } from "./recording.ts";

// Contract test (ADR-002): the live ISC pull against a recording fake answering with core's
// fictional v2025 pages. Page 1 is padded to a full page with people, so the pull asks for page 2,
// and must drop every person before a page is kept. Any other call fails the test.
const DIR = new URL("../../core/tests/fixtures/sailpoint/", import.meta.url);
const page = (name: string) => JSON.parse(readFileSync(new URL(name, DIR), "utf8")) as Record<string, unknown>[];
const CONFIG = { tenant: "contoso", clientId: "fake-pat-client-id", clientSecret: "env:NHI_ISC_SECRET" };
const NOW = new Date("2026-11-05T00:00:00Z");
const TOKEN = "fake-isc-token";
const API = apiUrl(CONFIG);
const ID = (n: number) => `2c9180858a1b0000000000000000000${n}`;
const people = Array.from({ length: LIMIT - 3 }, (_, i) => ({ id: `p${i}`, name: `Person ${i}`, sourceId: "s", nativeIdentity: `person-${i}`, isMachine: false }));
const OWNERS = encodeURIComponent('id in ("2c9180858a1b0000000000000000b001","2c9180858a1b0000000000000000b002")');
const q = (n: number) => `limit=${LIMIT}&offset=${n}`;

const routes = (): Record<string, unknown> => ({
  [`POST ${tokenUrl(CONFIG)}`]: { access_token: TOKEN, token_type: "bearer", expires_in: 749 },
  [`GET ${API}/accounts?sorters=id&${q(0)}`]: [...page("accounts-1.json"), ...people],
  [`GET ${API}/accounts?sorters=id&${q(LIMIT)}`]: page("accounts-2.json"),
  [`GET ${API}/accounts/${ID(1)}/entitlements?${q(0)}`]: page(`entitlements-${ID(1)}.json`),
  [`GET ${API}/accounts/${ID(4)}/entitlements?${q(0)}`]: page(`entitlements-${ID(4)}.json`),
  [`GET ${API}/identities?defaultFilter=NONE&filters=${OWNERS}&${q(0)}`]: page("owners-1.json"),
});

test("a PAT pull lists every account, keeps the machines, and reads their entitlements and owners", async () => {
  const r = routes();
  const rec = recordingFetch(r);
  const { doc, warnings } = await pullSnapshot("sailpoint:prod", CONFIG, NOW, { fetch: rec.fetch, env: { NHI_ISC_SECRET: "fake-pat-secret" } });
  assert.deepEqual(rec.unexpected, []);
  assert.deepEqual(rec.seen.map((s) => `${s.method} ${s.url}`), Object.keys(r));
  assert.equal(rec.seen[0].body, "grant_type=client_credentials&client_id=fake-pat-client-id&client_secret=fake-pat-secret");
  for (const s of rec.seen.slice(1)) assert.equal(s.headers.authorization, `Bearer ${TOKEN}`);
  assert.deepEqual(warnings, []);
  assert.deepEqual(doc.identities.map((i) => i.id), [...[1, 3, 4].map((n) => `sailpoint:${ID(n)}`), "sailpoint:2c9180835d2e5168015d32f890ca1599"], "the recommended-machine account is kept too");
  assert.equal(doc.identities.find((i) => i.displayName === "svc-report")?.owner?.active, false);
  const text = JSON.stringify(doc);
  assert.ok(!text.includes(TOKEN) && !text.includes("fake-pat-secret") && !text.includes("Person 0") && !text.includes("jdoe"));
});

test("without idn:identity:read the owners stay, unchecked, and the sync says what it skipped", async () => {
  const r = routes();
  r[`GET ${API}/identities?defaultFilter=NONE&filters=${OWNERS}&${q(0)}`] = new Response("{}", { status: 403 });
  const rec = recordingFetch(r);
  const { doc, warnings } = await pullSnapshot("sailpoint:prod", { tenant: "contoso", accessToken: "env:T" }, NOW, { fetch: rec.fetch, env: { T: TOKEN } });
  assert.equal(rec.seen[0].method, "GET");
  assert.deepEqual(warnings, ["skipped owner status: ISC answered 403 (needs idn:identity:read)"]);
  assert.deepEqual(doc.identities.find((i) => i.displayName === "svc-report")?.owner, { name: "Pat Leaver" });
});

test("password and token paths, and other hosts, are refused; a bad tenant throws", async () => {
  const client = new ReadOnlyClient(sailpointLive.policy(CONFIG), { fetch: recordingFetch({}).fetch });
  for (const path of ["v2025/password-change-status/x", "v2025/personal-access-tokens", "beta/oauth-clients"]) {
    await assert.rejects(client.get(`https://contoso.api.identitynow.com/${path}`, {}), /credential-retrieval path/);
  }
  await assert.rejects(client.get("https://evil.example.com/v2025/accounts", {}), /host not allowed/);
  assert.throws(() => sailpointLive.policy({ tenant: "contoso.evil", accessToken: "env:T" }), /tenant/);
});
