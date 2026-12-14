import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { oktaMapper, type InputFile } from "@nhi-toolkit/core";
import { HttpError, ReadOnlyClient } from "../src/http.ts";
import { pullSnapshot } from "../src/live.ts";
import { logsUrl, oktaLive } from "../src/okta-live.ts";
import { recordingFetch } from "./recording.ts";
import { analyze as orphanOwner } from "@nhi-toolkit/orphan-owner/engine";

// Contract test (ADR-002): the live Okta pull against a recording fake that answers with the
// fictional pages Scope Drift Trimmer's Okta fixtures hold. Any other call fails it, each
// recorded call is made once, and the snapshot matches what file mode builds from those pages.
const DIR = new URL("../../../tools/scope-drift-trimmer/tests/fixtures/okta/", import.meta.url);
const page = (name: string) => JSON.parse(readFileSync(new URL(name, DIR), "utf8")) as Record<string, unknown>[];
const DOMAIN = "example-org.okta.example";
const O = `https://${DOMAIN}`;
const CONFIG = { domain: DOMAIN, apiToken: "env:NHI_OKTA_TOKEN" };
const TOKEN = "fake-okta-api-token-value";
const NOW = new Date("2026-11-05T00:00:00Z");
const APPS = ["0oa1oktasvc00001", "0oa1oktasvc00002", "0oa1oktasvc00003", "0oa1oktasvc00004"];
const API_TOKENS = [{
  id: "00Tfakeapitoken001", name: "ci-deploy", userId: "00u1oktaadmin0001", clientName: "Okta API",
  created: "2025-06-01T00:00:00.000Z", lastUpdated: "2025-06-01T00:00:00.000Z", expiresAt: "2026-12-01T00:00:00.000Z",
  tokenWindow: "P30D", network: { connection: "ANYWHERE" }, _link: { self: { href: `${O}/api/v1/api-tokens/00Tfakeapitoken001` } },
}];

const linked = (body: unknown, next?: string) =>
  new Response(JSON.stringify(body), { headers: next ? { link: `<${next}>; rel="next"` } : {} });

const routes = (): Record<string, unknown> => {
  const clients = page("clients.json");
  const others = page("grants-others.json");
  const r: Record<string, unknown> = {
    [`GET ${O}/oauth2/v1/clients?limit=200`]: linked(clients.slice(0, 3), `${O}/oauth2/v1/clients?limit=200&after=0oa1oktasvc00003`),
    [`GET ${O}/oauth2/v1/clients?limit=200&after=0oa1oktasvc00003`]: linked(clients.slice(3)),
    [`GET ${O}/api/v1/apps/0oa1oktasvc00001/grants`]: page("grants-0oa1oktasvc00001.json"),
    [`GET ${logsUrl(DOMAIN, APPS, NOW)}`]: page("system-log.json").filter((e) => APPS.includes(String((e.actor as { id: string }).id))),
    [`GET ${O}/api/v1/api-tokens`]: API_TOKENS,
    [`GET ${O}/integrations/api/v1/api-services?limit=200`]: [{ id: "0oa1fakeint000001", type: "acme_siem", name: "Acme SIEM", createdAt: "2026-03-01T00:00:00.000Z", createdBy: "00u1oktaadmin0001", grantedScopes: ["okta.logs.read"] }],
  };
  for (const id of APPS.slice(1)) r[`GET ${O}/api/v1/apps/${id}/grants`] = others.filter((g) => g.clientId === id);
  return r;
};
const pull = (r: Record<string, unknown>, config: Record<string, unknown> = CONFIG) => {
  const rec = recordingFetch(r);
  return { rec, run: pullSnapshot("okta:example", config, NOW, { fetch: rec.fetch, env: { NHI_OKTA_TOKEN: TOKEN }, run: async () => TOKEN }) };
};

test("the live pull makes exactly the recorded GETs and builds what file mode builds, plus API tokens", async () => {
  const r = routes();
  const { rec, run } = pull(r);
  const { doc, warnings } = await run;
  assert.deepEqual(rec.unexpected, []);
  assert.deepEqual(rec.seen.map((s) => `${s.method} ${s.url}`).sort(), Object.keys(r).sort(), "each recorded call once, no other");
  assert.ok(rec.seen.every((s) => s.method === "GET" && s.headers.authorization === `SSWS ${TOKEN}`));
  assert.deepEqual(warnings, []);
  assert.match(logsUrl(DOMAIN, APPS, NOW), /since=2026-08-07T00:00:00Z&until=2026-11-05T00:00:00Z&limit=1000&filter=actor\.id%20eq%20%220oa1oktasvc00001%22%20or%20/);

  const files: InputFile[] = readdirSync(DIR).filter((n) => n !== "exported-at.json").map((name) => ({ name, content: readFileSync(new URL(name, DIR), "utf8") }));
  const fileMode = oktaMapper.parse(files, NOW);
  const apps = doc.identities.filter((i) => i.id.startsWith("okta:app/") && !i.tags?.includes("third-party"));
  assert.deepEqual(
    apps.map((i) => [i.id, i.grants!.map((g) => [g.permission, g.lastUsedAt, g.usageKnown])]),
    fileMode.map((i) => [i.id, i.grants!.map((g) => [g.permission, g.lastUsedAt, g.usageKnown])]),
  );
  assert.ok(apps.every((i) => i.usageLevel === "per-grant"));

  const token = doc.identities.find((i) => i.id === "okta:api-token/00Tfakeapitoken001")!;
  assert.deepEqual([token.kind, token.displayName, token.owner?.name, token.usageLevel], ["api-key", "ci-deploy", "00u1oktaadmin0001", "none"]);
  assert.deepEqual(token.credentials, [{ id: "00Tfakeapitoken001", type: "api-key", location: "platform", createdAt: "2025-06-01T00:00:00.000Z", expiresAt: "2026-12-01T00:00:00.000Z" }]);
  const siem = doc.identities.find((i) => i.id === "okta:app/0oa1fakeint000001")!;
  assert.deepEqual([siem.tags, siem.grants!.map((g) => g.permission)], [["third-party", "integration:acme_siem", "publisher:Acme SIEM"], ["okta.logs.read"]]);
  assert.deepEqual(doc.syncs!.map((s) => [s.mode, s.complete]), [["live", true]]);
  assert.ok(!JSON.stringify(doc).includes(TOKEN), "the API token is not in the snapshot");
});

test("without the System Log or API-token scopes the sync goes on, says so, and judges no grant", async () => {
  const r = routes();
  r[`GET ${logsUrl(DOMAIN, APPS, NOW)}`] = new Response("{}", { status: 403 });
  r[`GET ${O}/api/v1/api-tokens`] = new Response("{}", { status: 403 });
  const { rec, run } = pull(r, { domain: DOMAIN, accessToken: "cmd:print-okta-token" });
  const { doc, warnings } = await run;
  assert.deepEqual(rec.unexpected, []);
  assert.ok(rec.seen.every((s) => s.headers.authorization === `Bearer ${TOKEN}`));
  assert.deepEqual(warnings, [
    "skipped the System Log: Okta answered 403 (needs okta.logs.read)",
    "skipped API tokens: Okta answered 403 (needs okta.apiTokens.read)",
  ]);
  assert.ok(doc.identities.flatMap((i) => i.grants ?? []).every((g) => g.usageKnown === false));
  assert.equal(doc.identities.some((i) => i.kind === "api-key"), false);
});

test("a refused core call stops the sync, and the error carries no token", async () => {
  const r = routes();
  r[`GET ${O}/api/v1/apps/0oa1oktasvc00002/grants`] = new Response("{}", { status: 401 });
  const { run } = pull(r);
  await assert.rejects(run, (e: Error) => e.message === `GET ${DOMAIN}/api/v1/apps/0oa1oktasvc00002/grants answered 401` && !e.message.includes(TOKEN));
});

test("the policy allows only the org's host and never a client-secret path; config needs a domain and a token reference", async () => {
  const c = new ReadOnlyClient(oktaLive.policy(CONFIG), { fetch: async () => Response.json([]) });
  for (const url of [`${O}/api/v1/apps/0oa1/credentials/secrets`, `${O}/oauth2/v1/clients/0oa1/lifecycle/newSecret`, "https://other.okta.example/api/v1/logs"]) {
    await assert.rejects(c.get(url), (e) => e instanceof HttpError && e.status === null);
  }
  assert.throws(() => oktaLive.policy({ apiToken: "env:X" }), /domain .* is required/);
  assert.throws(() => oktaLive.policy({ domain: DOMAIN }), /accessToken or apiToken is required/);
  assert.throws(() => oktaLive.policy({ ...CONFIG, aiAgents: "yes" }), /aiAgents is true or false/);
});

// Okta for AI Agents, opted in: two pages of fictional agents, the first agent's keys, none for
// the second. The active agent records no owner, so Orphan Owner reports it.
const AI = `${O}/workload-principals/api/v1/ai-agents`;
const aiAgent = (id: string, status: string) => ({
  id, status, created: "2026-05-01T00:00:00.000Z", lastUpdated: "2026-05-01T00:00:00.000Z", source: "MANUAL",
  profile: { name: `invoice-bot-${id.slice(-1)}` }, signOnProvider: { appInstanceId: "0oa1oktasvc00001" }, _links: { self: { href: `${AI}/${id}` } },
});
const aiRoutes = () => ({
  ...routes(),
  [`GET ${AI}?limit=200`]: linked({ data: [aiAgent("wlp1fakeagent0001", "ACTIVE")], _links: {} }, `${AI}?limit=200&after=wlp1fakeagent0001`),
  [`GET ${AI}?limit=200&after=wlp1fakeagent0001`]: { data: [aiAgent("wlp1fakeagent0002", "STAGED")], _links: {} },
  [`GET ${AI}/wlp1fakeagent0001/credentials/jwks`]: { data: [{ id: "pks1fakekey0001", kid: "k1", kty: "RSA", alg: "RS256", use: "sig", status: "ACTIVE", e: "AQAB", n: "fake-modulus-value", created: "2026-05-02T00:00:00.000Z" }], _links: {} },
  [`GET ${AI}/wlp1fakeagent0002/credentials/jwks`]: { data: [], _links: {} },
});

test("with aiAgents on, the pull reads the registered agents and their keys, and the active one is reported as unowned", async () => {
  const r = aiRoutes();
  const { rec, run } = pull(r, { ...CONFIG, aiAgents: true });
  const { doc, warnings } = await run;
  assert.deepEqual(rec.unexpected, []);
  assert.deepEqual(rec.seen.map((s) => `${s.method} ${s.url}`).sort(), Object.keys(r).sort(), "each recorded call once, no other");
  assert.deepEqual(warnings, []);
  const agents = doc.identities.filter((i) => i.kind === "ai-agent");
  assert.deepEqual(agents.map((i) => [i.id, i.status, i.credentials!.map((c) => c.id)]), [
    ["okta:ai-agent/wlp1fakeagent0001", "active", ["jwk/pks1fakekey0001"]],
    ["okta:ai-agent/wlp1fakeagent0002", "disabled", []],
  ]);
  assert.ok(!JSON.stringify(doc).includes("fake-modulus-value"), "no key material in the snapshot");
  const app = doc.identities.find((i) => i.id === "okta:app/0oa1oktasvc00001")!;
  assert.ok(app.links?.some((l) => l.rel === "used-by" && l.target === "okta:ai-agent/wlp1fakeagent0001"));
  const orphans = orphanOwner(doc).findings.filter((f) => f.identityId.startsWith("okta:ai-agent/"));
  assert.deepEqual(orphans.map((f) => [f.identityId, f.ruleId]), [["okta:ai-agent/wlp1fakeagent0001", "orphan-owner/owner-unknown"]]);
});

test("without aiAgents no AI agent call is made; without the subscription the sync goes on and says so; providers are refused", async () => {
  const off = pull(routes());
  await off.run;
  assert.ok(!off.rec.seen.some((s) => s.url.includes("/workload-principals/")));

  const r = aiRoutes();
  r[`GET ${AI}?limit=200`] = new Response("{}", { status: 404 });
  const { doc, warnings } = await pull(r, { ...CONFIG, aiAgents: true }).run;
  assert.deepEqual(warnings, ["skipped AI agents: Okta answered 404 (needs okta.aiAgents.read and Okta for AI Agents)"]);
  assert.equal(doc.identities.some((i) => i.kind === "ai-agent"), false);

  const c = new ReadOnlyClient(oktaLive.policy({ ...CONFIG, aiAgents: true }), { fetch: async () => Response.json([]) });
  await assert.rejects(c.get(`${O}/workload-principals/api/v1/ai-agent-providers`), (e) => e instanceof HttpError && e.status === null);
});
