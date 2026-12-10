import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ReadOnlyClient } from "../src/http.ts";
import { pullSnapshot } from "../src/live.ts";
import { API_VERSION, QUERIES, salesforceLive, tokenUrl } from "../src/salesforce-live.ts";
import { recordingFetch } from "./recording.ts";

// Contract test (ADR-002): the live Salesforce pull against a recording fake answering with core's
// fictional pages. Any other call fails the test.
const DIR = new URL("../../core/tests/fixtures/salesforce/", import.meta.url);
const page = (name: string) => JSON.parse(readFileSync(new URL(name, DIR), "utf8"));
const CONFIG = { instance: "https://contoso.my.salesforce.com", clientId: "3MVGFAKECLIENT", clientSecret: "env:NHI_SF_SECRET" };
const NOW = new Date("2026-11-05T00:00:00Z");
const TOKEN = "fake-sf-access-token";
const O = "https://contoso.my.salesforce.com";
const q = (soql: string) => `GET ${O}/services/data/${API_VERSION}/query?q=${encodeURIComponent(soql)}`;
const users = page("users-1.json").records;
const one = (r: unknown, more?: string) => ({ totalSize: 1, done: !more, records: [{ ...(r as object), attributes: { type: "User", url: "/services/data/v62.0/sobjects/User/x" } }], ...(more && { nextRecordsUrl: more }) });

const routes = (): Record<string, unknown> => ({
  [`POST ${tokenUrl(CONFIG)}`]: { access_token: TOKEN, instance_url: O, token_type: "Bearer" },
  [q(QUERIES.usersByProfile)]: one(users[0]),
  [q(QUERIES.usersByLicense)]: one(users[0]),
  [q(QUERIES.usersByPermissionSet)]: { totalSize: 0, done: false, records: [], nextRecordsUrl: `/services/data/${API_VERSION}/query/01gFAKE-2000` },
  [`GET ${O}/services/data/${API_VERSION}/query/01gFAKE-2000`]: one(users[1]),
  [q(QUERIES.assignments(["005FAKE0000000001", "005FAKE0000000002"]))]: page("permission-set-assignments-1.json"),
  [q(QUERIES.connectedApps)]: page("connected-apps-1.json"),
  [q(QUERIES.oauthTokens)]: page("oauth-tokens-1.json"),
});

test("a pull reads API Only users three ways, follows nextRecordsUrl, then permission sets, connected apps and token use", async () => {
  const r = routes();
  const rec = recordingFetch(r);
  const { doc, warnings } = await pullSnapshot("salesforce:prod", CONFIG, NOW, { fetch: rec.fetch, env: { NHI_SF_SECRET: "fake-client-secret" } });
  assert.deepEqual([rec.unexpected, warnings], [[], []]);
  assert.deepEqual(rec.seen.map((s) => `${s.method} ${s.url}`), Object.keys(r));
  assert.equal(rec.seen[0].body, "grant_type=client_credentials&client_id=3MVGFAKECLIENT&client_secret=fake-client-secret");
  for (const s of rec.seen.slice(1)) assert.equal(s.headers.authorization, `Bearer ${TOKEN}`);
  assert.deepEqual(doc.identities.map((i) => [i.id, i.grants?.length]), [
    ["salesforce:user/005FAKE0000000001", 2], ["salesforce:user/005FAKE0000000002", 2],
    ["salesforce:app/0H4FAKE0000000001", 0], ["salesforce:app/0H4FAKE0000000002", 0], ["salesforce:app/Salesforce-CLI", 0],
  ]);
  const text = JSON.stringify(doc);
  for (const gone of [TOKEN, "fake-client-secret", "sobjects/User"]) assert.ok(!text.includes(gone), gone);
  for (const soql of Object.values(QUERIES)) assert.doesNotMatch(String(typeof soql === "function" ? soql(["x"]) : soql), /AccessToken|RequestToken|DeleteToken/);
});

test("objects the user can't see are skipped with a note; only the token and query resources may be called", async () => {
  const r = routes();
  r[q(QUERIES.oauthTokens)] = new Response('[{"errorCode":"INVALID_TYPE"}]', { status: 400 });
  const { warnings } = await pullSnapshot("salesforce:prod", CONFIG, NOW, { fetch: recordingFetch(r).fetch, env: { NHI_SF_SECRET: "x" } });
  assert.deepEqual(warnings.map((w) => /skipped OAuth token use: Salesforce answered 403/.test(w)), [true]);
  const client = new ReadOnlyClient(salesforceLive.policy(CONFIG), { fetch: recordingFetch({}).fetch });
  for (const path of [`/services/data/${API_VERSION}/sobjects/User/005FAKE/password`, "/services/oauth2/revoke", `/services/data/${API_VERSION}/tooling/query`, "/secur/frontdoor.jsp"]) {
    await assert.rejects(client.get(`${O}${path}?q=x`, {}), /credential-retrieval path/, path);
  }
  await assert.rejects(client.get("https://login.salesforce.com/services/oauth2/token", {}), /host not allowed/);
  assert.throws(() => salesforceLive.policy({ instance: "https://login.salesforce.com", accessToken: "env:T" }), /My Domain/);
  assert.throws(() => salesforceLive.policy({ instance: O }), /accessToken, or clientId/);
});
