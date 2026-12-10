import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ReadOnlyClient } from "../src/http.ts";
import { pullSnapshot } from "../src/live.ts";
import { slackLive } from "../src/slack-live.ts";
import { recordingFetch } from "./recording.ts";

// Contract test (ADR-002): the live Slack pull against a recording fake answering with core's
// fictional pages. Any other call fails the test.
const DIR = new URL("../../core/tests/fixtures/slack/", import.meta.url);
const page = (name: string) => JSON.parse(readFileSync(new URL(name, DIR), "utf8"));
const CONFIG = { token: "env:NHI_SLACK_TOKEN" };
const NOW = new Date("2026-11-05T00:00:00Z");
const TOKEN = "fake-slack-user-token";
const API = "https://slack.com/api";
const users = page("users-1.json");

const routes = (): Record<string, unknown> => ({
  [`GET ${API}/users.list?limit=200`]: { ok: true, members: users.members.slice(0, 2), response_metadata: { next_cursor: "dXNlcjpV" } },
  [`GET ${API}/users.list?limit=200&cursor=dXNlcjpV`]: { ok: true, members: users.members.slice(2), response_metadata: { next_cursor: "" } },
  [`GET ${API}/team.integrationLogs?count=100&page=1`]: page("integration-logs-1.json"),
});

test("a pull keeps bot users only, follows the cursor, and reads the install log without channels", async () => {
  const r = routes();
  const rec = recordingFetch(r);
  const { doc, warnings } = await pullSnapshot("slack:contoso", CONFIG, NOW, { fetch: rec.fetch, env: { NHI_SLACK_TOKEN: TOKEN } });
  assert.deepEqual([rec.unexpected, warnings], [[], []]);
  assert.deepEqual(rec.seen.map((s) => `${s.method} ${s.url}`), Object.keys(r));
  for (const s of rec.seen) assert.equal(s.headers.authorization, `Bearer ${TOKEN}`);
  assert.deepEqual(doc.identities.map((i) => [i.id, i.status]), [["slack:app/A0FAKEDEPLOY", "active"], ["slack:app/A0FAKESURVEY", "disabled"], ["slack:app/service-1234", "active"]]);
  const text = JSON.stringify(doc);
  for (const gone of [TOKEN, "dana.owner@contoso.example", "Dana Owner", "alerts"]) assert.ok(!text.includes(gone), gone);
});

test("a missing admin scope skips the log with a note; other errors stop the sync; only the two methods may be called", async () => {
  const r = routes();
  r[`GET ${API}/team.integrationLogs?count=100&page=1`] = { ok: false, error: "missing_scope" };
  const { warnings } = await pullSnapshot("slack:contoso", CONFIG, NOW, { fetch: recordingFetch(r).fetch, env: { NHI_SLACK_TOKEN: TOKEN } });
  assert.match(warnings[0], /skipped the install log: Slack answered 403/);
  r[`GET ${API}/users.list?limit=200`] = { ok: false, error: "invalid_auth" };
  await assert.rejects(pullSnapshot("slack:contoso", CONFIG, NOW, { fetch: recordingFetch(r).fetch, env: { NHI_SLACK_TOKEN: TOKEN } }), /invalid_auth/);
  const client = new ReadOnlyClient(slackLive.policy(CONFIG), { fetch: recordingFetch({}).fetch });
  for (const m of ["oauth.v2.access", "chat.postMessage?channel=x&text=y", "apps.manifest.export", "tooling.tokens.rotate", "admin.apps.approve"]) {
    await assert.rejects(client.get(`${API}/${m}`, {}), /credential-retrieval path/, m);
  }
  assert.throws(() => slackLive.policy({}), /token/);
});
