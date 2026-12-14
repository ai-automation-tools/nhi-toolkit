import { strict as assert } from "node:assert";
import { test } from "node:test";
import { oktaMapper, validateInventory } from "../src/index.ts";

// Fictional Okta for AI Agents pages: three registered agents (active, staged, inactive), the
// active one's keys (one active, one inactive), and the service app it signs on through.
const O = "https://example-org.okta.example/workload-principals/api/v1/ai-agents";
const agent = (id: string, status: string, extra: object = {}) => ({
  id, status, created: "2026-05-01T00:00:00.000Z", lastUpdated: "2026-05-02T00:00:00.000Z", source: "MANUAL",
  profile: { name: `Agent ${id.slice(-2)}`, description: "fictional" }, _links: { self: { href: `${O}/${id}` } }, ...extra,
});
const AGENTS = [
  agent("wlp1fakeagent0001", "ACTIVE", { signOnProvider: { appInstanceId: "0oa1fakesvc000001" } }),
  agent("wlp1fakeagent0002", "STAGED", { source: "DISCOVERED" }),
  agent("wlp1fakeagent0003", "INACTIVE", { appId: "0oa1fakeother0001" }),
];
const key = (id: string, status: string) => ({ id, kid: `kid-${id}`, kty: "RSA", alg: "RS256", use: "sig", status, e: "AQAB", n: "fake-modulus-value", created: "2026-05-03T00:00:00.000Z", lastUpdated: "2026-05-03T00:00:00.000Z" });
const client = { client_id: "0oa1fakesvc000001", client_name: "Agent sign-on", application_type: "service" };
const files = (keys: object[] = [key("pks1fakekey0001", "ACTIVE"), key("pks1fakekey0002", "INACTIVE")], keyFile = "ai-agent-jwks-wlp1fakeagent0001.json") => [
  { name: "clients-1.json", content: JSON.stringify([client]) },
  { name: "ai-agents-1.json", content: JSON.stringify({ data: AGENTS, _links: { self: { href: O } } }) },
  { name: keyFile, content: JSON.stringify(keys) },
];
const NOW = new Date("2026-12-14T00:00:00Z");

test("registered AI agents become ai-agent identities with key ids and dates, no owner and no use grade", () => {
  const ids = oktaMapper.parse(files(), NOW);
  const agents = ids.filter((i) => i.kind === "ai-agent");
  assert.deepEqual(agents.map((i) => [i.id, i.status, i.tags]), [
    ["okta:ai-agent/wlp1fakeagent0001", "active", ["okta-ai-agent", "registered:manual", "sign-on-app:0oa1fakesvc000001"]],
    ["okta:ai-agent/wlp1fakeagent0002", "disabled", ["okta-ai-agent", "staged", "registered:discovered"]],
    ["okta:ai-agent/wlp1fakeagent0003", "disabled", ["okta-ai-agent", "registered:manual", "sign-on-app:0oa1fakeother0001"]],
  ]);
  const [active] = agents;
  assert.deepEqual(active.credentials, [{ id: "jwk/pks1fakekey0001", type: "other", location: "platform", createdAt: "2026-05-03T00:00:00.000Z" }]);
  assert.deepEqual([active.displayName, active.createdAt, active.usageLevel, "owner" in active], ["Agent 01", "2026-05-01T00:00:00.000Z", "none", false]);
  assert.ok(!JSON.stringify(ids).includes("fake-modulus-value"), "no key material is kept");

  const app = ids.find((i) => i.id === "okta:app/0oa1fakesvc000001")!;
  assert.deepEqual(app.links, [{ rel: "used-by", target: "okta:ai-agent/wlp1fakeagent0001" }]);
  assert.equal(validateInventory({ schemaVersion: "0.2", generatedAt: NOW.toISOString(), producer: { name: "t", version: "0" }, identities: ids }), null);
  assert.deepEqual(oktaMapper.notes!(files(), NOW).sources?.["okta:ai-agent/wlp1fakeagent0001"], ["ai-agent-jwks-wlp1fakeagent0001.json", "ai-agents-1.json"]);
});

test("an agents page saved as a bare array reads the same as the whole response", () => {
  const bare = files().map((f) => (f.name === "ai-agents-1.json" ? { ...f, content: JSON.stringify(AGENTS) } : f));
  assert.deepEqual(oktaMapper.parse(bare, NOW), oktaMapper.parse(files(), NOW));
});

test("an empty AI agent list, saved whole, reads as no records; another empty envelope isn't an Okta page", () => {
  assert.equal(oktaMapper.accepts({ data: [], _links: { self: { href: `${O}/wlp1fakeagent0002/credentials/jwks` } } }), true);
  assert.equal(oktaMapper.accepts({ data: [], _links: { self: { href: "https://example.invalid/api/things" } } }), false);
  const none = files().map((f) => (f.name === "ai-agents-1.json" ? { ...f, content: JSON.stringify({ data: [], _links: { self: { href: O } } }) } : f)).filter((f) => !f.name.startsWith("ai-agent-jwks"));
  assert.equal(oktaMapper.parse(none, NOW).some((i) => i.kind === "ai-agent"), false);
});

test("a keys page holding a private key, or not named for its agent, is refused", () => {
  assert.throws(() => oktaMapper.parse(files([{ ...key("pks1fakekey0001", "ACTIVE"), d: "fake-private" }])), /private key/);
  assert.throws(() => oktaMapper.parse(files(undefined, "jwks.json")), /ai-agent-jwks-<agent id>\.json/);
});
