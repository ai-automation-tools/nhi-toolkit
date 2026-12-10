import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { githubLive } from "../src/github-live.ts";
import { ReadOnlyClient } from "../src/http.ts";
import { pullSnapshot } from "../src/live.ts";
import { recordingFetch } from "./recording.ts";

// Contract test (ADR-002): the live GitHub pull against a recording fake answering with core's
// fictional pages. Any other call fails the test.
const DIR = new URL("../../core/tests/fixtures/github/", import.meta.url);
const page = (name: string) => JSON.parse(readFileSync(new URL(name, DIR), "utf8")) as unknown;
const CONFIG = { org: "contoso", token: "env:GH_TOKEN" };
const NOW = new Date("2026-11-05T00:00:00Z");
const TOKEN = "fake-installation-token";
const O = "https://api.github.com/orgs/contoso";
const P = "per_page=100&page=1";

const routes = (): Record<string, unknown> => ({
  [`GET ${O}`]: { login: "contoso", id: 1001, type: "Organization", billing_email: "billing@contoso.example", plan: { name: "enterprise" } },
  [`GET ${O}/installations?${P}`]: page("installations-1.json"),
  [`GET ${O}/personal-access-tokens?${P}`]: page("personal-access-tokens-1.json"),
  [`GET ${O}/personal-access-tokens/7001/repositories?${P}`]: page("pat-repositories-7001.json"),
  [`GET ${O}/credential-authorizations?${P}`]: page("credential-authorizations-1.json"),
  [`GET ${O}/repos?type=all&${P}`]: [{ name: "infra-config", full_name: "contoso/infra-config" }, { name: "website", full_name: "contoso/website", archived: true }],
  [`GET https://api.github.com/repos/contoso/infra-config/keys?${P}`]: page("deploy-keys-infra-config.json"),
  [`GET https://api.github.com/repos/contoso/website/keys?${P}`]: [],
});

test("a pull reads the org's installations, tokens, SSO credentials and every repo's deploy keys", async () => {
  const r = routes();
  const rec = recordingFetch(r);
  const { doc, warnings } = await pullSnapshot("github:contoso", CONFIG, NOW, { fetch: rec.fetch, env: { GH_TOKEN: TOKEN } });
  assert.deepEqual(rec.unexpected, []);
  assert.deepEqual(rec.seen.map((s) => `${s.method} ${s.url}`), Object.keys(r));
  for (const s of rec.seen) assert.deepEqual([s.headers.authorization, s.headers["x-github-api-version"]], [`Bearer ${TOKEN}`, "2022-11-28"]);
  assert.deepEqual(warnings, []);
  assert.equal(doc.identities.length, 7);
  const text = JSON.stringify(doc);
  for (const gone of [TOKEN, "FAKE1234", "ssh-ed25519", "billing@contoso.example"]) assert.ok(!text.includes(gone), gone);
});

test("a token that can't read a part skips it with a note", async () => {
  const r = routes();
  r[`GET ${O}/personal-access-tokens?${P}`] = new Response("{}", { status: 403 });
  r[`GET ${O}/credential-authorizations?${P}`] = new Response("{}", { status: 404 });
  const { doc, warnings } = await pullSnapshot("github:contoso", CONFIG, NOW, { fetch: recordingFetch(r).fetch, env: { GH_TOKEN: TOKEN } });
  assert.deepEqual(warnings, [
    "skipped fine-grained tokens: GitHub answered 403 (needs a GitHub App installation token with org Personal access tokens: read)",
    "skipped SSO credential authorizations: GitHub answered 404 (needs an org owner's token on an org using SAML SSO)",
  ]);
  assert.deepEqual(doc.identities.map((i) => i.id.split("/")[0]).sort(), ["github:deploy-key", "github:deploy-key", "github:installation", "github:installation"]);
});

test("secrets, variables and token minting, other hosts and every POST are refused; a bad org throws", async () => {
  const client = new ReadOnlyClient(githubLive.policy(CONFIG), { fetch: recordingFetch({}).fetch });
  for (const path of ["orgs/contoso/actions/secrets", "repos/contoso/website/actions/variables", "app/installations/501/access_tokens"]) {
    await assert.rejects(client.get(`https://api.github.com/${path}`, {}), /credential-retrieval path/);
  }
  await assert.rejects(client.get("https://uploads.github.com/orgs/contoso", {}), /host not allowed/);
  await assert.rejects(client.post(`${O}/installations`, "{}", {}), /POST/);
  assert.throws(() => githubLive.policy({ org: "contoso/../x", token: "env:T" }), /org/);
});

test("GitHub Enterprise Server: apiUrl sets the one host the pull may reach", async () => {
  const client = new ReadOnlyClient(githubLive.policy({ ...CONFIG, apiUrl: "https://ghe.example.com/api/v3" }), { fetch: recordingFetch({}).fetch });
  await assert.rejects(client.get("https://api.github.com/orgs/contoso", {}), /host not allowed/);
  for (const bad of ["http://ghe.example.com/api/v3", "https://ghe.example.com/", "https://ghe.example.com/api/v3?x=1", "ghe.example.com"]) {
    assert.throws(() => githubLive.policy({ ...CONFIG, apiUrl: bad }), /apiUrl/, bad);
  }
});
