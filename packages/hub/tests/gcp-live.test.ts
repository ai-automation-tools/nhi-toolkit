import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ACTIVITY_TYPES, gcpLive, policyUrl } from "../src/gcp-live.ts";
import { ReadOnlyClient } from "../src/http.ts";
import { pullSnapshot } from "../src/live.ts";
import { recordingFetch } from "./recording.ts";

// Contract test (ADR-002): the live GCP pull against a recording fake answering with core's
// fictional pages, the service-account list split over two pages. Any other call fails the test.
const DIR = new URL("../../core/tests/fixtures/gcp/", import.meta.url);
const page = (name: string) => JSON.parse(readFileSync(new URL(name, DIR), "utf8")) as { accounts?: unknown[] };
const CONFIG = { projects: ["contoso-prod"], accessToken: "env:GCP_TOKEN" };
const NOW = new Date("2026-11-05T00:00:00Z");
const TOKEN = "fake-gcp-token";
const IAM = "https://iam.googleapis.com/v1/projects/contoso-prod/serviceAccounts";
const PA = "https://policyanalyzer.googleapis.com/v1/projects/contoso-prod/locations/global/activityTypes";
const sas = page("service-accounts-contoso-prod-1.json").accounts!;
const keysOf = (n: string) => `GET ${IAM}/${n}@contoso-prod.iam.gserviceaccount.com/keys?keyTypes=USER_MANAGED`;

const routes = (): Record<string, unknown> => ({
  [`GET ${IAM}?pageSize=100`]: { accounts: sas.slice(0, 1), nextPageToken: "fake-page-2" },
  [`GET ${IAM}?pageSize=100&pageToken=fake-page-2`]: { accounts: sas.slice(1) },
  [keysOf("svc-billing")]: {},
  [keysOf("legacy-deployer")]: page("keys-contoso-prod-1.json"),
  [keysOf("old-etl")]: {},
  [`POST ${policyUrl("contoso-prod")}`]: page("iam-policy-contoso-prod.json"),
  [`GET ${PA}/${ACTIVITY_TYPES[0]}/activities:query`]: page("activities-sa-contoso-prod-1.json"),
  [`GET ${PA}/${ACTIVITY_TYPES[1]}/activities:query`]: page("activities-key-contoso-prod-1.json"),
});

test("a pull lists each project's service accounts, keys, IAM policy and last authentication", async () => {
  const r = routes();
  const rec = recordingFetch(r);
  const { doc, warnings } = await pullSnapshot("gcp:prod", CONFIG, NOW, { fetch: rec.fetch, env: { GCP_TOKEN: TOKEN } });
  assert.deepEqual(rec.unexpected, []);
  assert.deepEqual(rec.seen.map((s) => `${s.method} ${s.url}`), Object.keys(r));
  for (const s of rec.seen) assert.equal(s.headers.authorization, `Bearer ${TOKEN}`);
  assert.equal(rec.seen.find((s) => s.method === "POST")!.body, '{"options":{"requestedPolicyVersion":3}}');
  assert.deepEqual(warnings, []);
  const deployer = doc.identities.find((i) => i.displayName === "Legacy deployer")!;
  assert.deepEqual([deployer.lastUsedAt, deployer.grants![0].permission, deployer.grants![0].usageKnown], [null, "roles/owner", true]);
  const text = JSON.stringify(doc);
  assert.ok(!text.includes(TOKEN) && !text.includes("dana.owner"));
});

test("without Policy Analyzer or the policy, the sync goes on and says what it skipped", async () => {
  const r = routes();
  for (const t of ACTIVITY_TYPES) r[`GET ${PA}/${t}/activities:query`] = new Response("{}", { status: 403 });
  r[`POST ${policyUrl("contoso-prod")}`] = new Response("{}", { status: 403 });
  const { doc, warnings } = await pullSnapshot("gcp:prod", CONFIG, NOW, { fetch: recordingFetch(r).fetch, env: { GCP_TOKEN: TOKEN } });
  assert.equal(warnings.length, 3);
  assert.match(warnings[0], /skipped the IAM policy of contoso-prod: GCP answered 403/);
  assert.match(warnings[1], /skipped serviceAccountLastAuthentication for contoso-prod: Policy Analyzer answered 403/);
  assert.deepEqual(doc.identities.map((i) => [i.usageLevel, i.grants!.length]), [["none", 0], ["none", 0], ["none", 0]]);
});

test("signing and token minting, other hosts and other projects' policies are refused", async () => {
  const client = new ReadOnlyClient(gcpLive.policy(CONFIG), { fetch: recordingFetch({}).fetch });
  for (const action of ["signBlob", "signJwt", "generateAccessToken"]) {
    await assert.rejects(client.get(`${IAM}/a@contoso-prod.iam.gserviceaccount.com:${action}`, {}), /credential-retrieval path/);
  }
  await assert.rejects(client.get("https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/a:generateAccessToken", {}), /host not allowed|credential-retrieval/);
  await assert.rejects(client.post(policyUrl("someone-else"), "{}", {}), /POST/);
  assert.throws(() => gcpLive.policy({ projects: ["Contoso_Prod"], accessToken: "env:T" }), /projects/);
  assert.throws(() => gcpLive.policy({ projects: ["contoso-prod"] }), /accessToken/);
});

test("with a scope, Cloud Asset's IAM search adds roles on the organisation, folders and resources", async () => {
  const r = routes();
  const search = JSON.parse(readFileSync(new URL("iam-search-1.json", DIR), "utf8")) as { results: { policy: { bindings: { members: string[] }[] } }[] };
  search.results[0].policy.bindings[0].members.push("user:dana.owner@contoso.example");
  const url = "https://cloudasset.googleapis.com/v1/organizations/100000000001:searchAllIamPolicies?query=memberTypes%3AserviceAccount&pageSize=500";
  r[`GET ${url}`] = search;
  const rec = recordingFetch(r);
  const { doc, warnings } = await pullSnapshot("gcp:prod", { ...CONFIG, scope: "organizations/100000000001" }, NOW, { fetch: rec.fetch, env: { GCP_TOKEN: TOKEN } });
  assert.deepEqual([rec.unexpected, warnings], [[], []]);
  const etl = doc.identities.find((i) => i.id.includes("old-etl"))!;
  assert.deepEqual(etl.grants!.map((g) => g.resource), ["gcp:projects/contoso-prod", "gcp:organizations/100000000001"]);
  assert.ok(!JSON.stringify(doc).includes("dana.owner"), "people in a searched policy are dropped");
  assert.throws(() => gcpLive.policy({ ...CONFIG, scope: "organizations/../x" }), /scope/);

  const r2 = routes();
  r2[`GET ${url}`] = new Response("{}", { status: 403 });
  const { warnings: w2 } = await pullSnapshot("gcp:prod", { ...CONFIG, scope: "organizations/100000000001" }, NOW, { fetch: recordingFetch(r2).fetch, env: { GCP_TOKEN: TOKEN } });
  assert.match(w2[0], /skipped IAM policies under organizations\/100000000001: Cloud Asset answered 403/);
});
