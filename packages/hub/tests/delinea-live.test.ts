import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { TAKE, delineaLive, tokenUrl } from "../src/delinea-live.ts";
import { ReadOnlyClient } from "../src/http.ts";
import { pullSnapshot } from "../src/live.ts";
import { recordingFetch } from "./recording.ts";

// Contract test (ADR-002): the live Secret Server pull against a recording fake answering with
// core's fictional pages. Any other call fails the test.
const DIR = new URL("../../core/tests/fixtures/delinea/", import.meta.url);
const page = (name: string) => JSON.parse(readFileSync(new URL(name, DIR), "utf8"));
const CONFIG = { url: "https://contoso.secretservercloud.example", username: "nhi-reader", password: "env:NHI_SS_PASSWORD" };
const NOW = new Date("2026-11-05T00:00:00Z");
const TOKEN = "fake-ss-token";
const API = "https://contoso.secretservercloud.example/api";
const secrets = () => {
  const d = page("secrets-1.json");
  d.records[1].checkOutUserName = "pat.person";
  d.records[0].extendedFields = [{ name: "Machine", value: "sql01.contoso.example" }];
  return { ...d, hasNext: true };
};

const routes = (): Record<string, unknown> => ({
  [`POST ${tokenUrl(CONFIG)}`]: { access_token: TOKEN, token_type: "bearer", expires_in: 1200 },
  [`GET ${API}/v2/secrets?take=${TAKE}&skip=0`]: secrets(),
  [`GET ${API}/v2/secrets?take=${TAKE}&skip=${TAKE}`]: { records: [], hasNext: false },
  [`GET ${API}/v1/secret-permissions?filter.secretId=101&take=100`]: page("secret-permissions-101.json"),
});

test("a pull searches secrets, keeps no exposed field or check-out user, and reads owners of secrets with their own permissions", async () => {
  const r = routes();
  const rec = recordingFetch(r);
  const { doc, warnings } = await pullSnapshot("delinea:prod", CONFIG, NOW, { fetch: rec.fetch, env: { NHI_SS_PASSWORD: "fake-password" } });
  assert.deepEqual([rec.unexpected, warnings], [[], []]);
  assert.deepEqual(rec.seen.map((s) => `${s.method} ${s.url}`), Object.keys(r));
  assert.equal(rec.seen[0].body, "grant_type=password&username=nhi-reader&password=fake-password");
  for (const s of rec.seen.slice(1)) assert.equal(s.headers.authorization, `Bearer ${TOKEN}`);
  assert.deepEqual(doc.identities.map((i) => [i.id, i.owner?.name]), [["delinea:secret/101", "Dana Owner"], ["delinea:secret/102", undefined]]);
  const text = JSON.stringify(doc);
  for (const gone of [TOKEN, "fake-password", "pat.person", "sql01.contoso.example", "DBA"]) assert.ok(!text.includes(gone), gone);
});

test("every path under one secret, exports, reports and one-time passwords are refused; config is checked", async () => {
  const client = new ReadOnlyClient(delineaLive.policy(CONFIG), { fetch: recordingFetch({}).fetch });
  for (const path of ["v2/secrets/101", "v1/secrets/101/fields/password", "v1/secrets/101/summary", "v1/secrets/101/settings", "v1/one-time-password-code/101", "v1/reports/execute", "v2/secrets/export"]) {
    await assert.rejects(client.get(`${API}/${path}`, {}), /credential-retrieval path/, path);
  }
  await assert.rejects(client.post(`${API}/v1/secrets/101/check-out`, "{}", {}), /POST|credential-retrieval/);
  await assert.rejects(client.get("https://elsewhere.example/api/v2/secrets", {}), /host not allowed/);
  assert.throws(() => delineaLive.policy({ url: "http://ss.example", accessToken: "env:T" }), /https/);
  assert.throws(() => delineaLive.policy({ url: "https://ss.example" }), /accessToken, or username/);
});
