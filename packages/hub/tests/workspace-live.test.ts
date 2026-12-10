import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ReadOnlyClient } from "../src/http.ts";
import { pullSnapshot } from "../src/live.ts";
import { workspaceLive } from "../src/workspace-live.ts";
import { recordingFetch } from "./recording.ts";

// Contract test (ADR-002): the live Workspace pull against a recording fake answering with core's
// fictional pages. Any other call fails the test.
const DIR = new URL("../../core/tests/fixtures/google-workspace/", import.meta.url);
const page = (name: string) => JSON.parse(readFileSync(new URL(name, DIR), "utf8"));
const CONFIG = { accessToken: "env:NHI_GWS_TOKEN" };
const NOW = new Date("2026-11-05T00:00:00Z");
const TOKEN = "fake-gws-token";
const D = "https://admin.googleapis.com/admin/directory/v1";
const ACT = "https://admin.googleapis.com/admin/reports/v1/activity/users/all/applications/token?eventName=activity&maxResults=1000&startTime=2026-05-09T00:00:00.000Z";
const USERS = `${D}/users?customer=my_customer&maxResults=500&fields=users(id),nextPageToken`;
const activity = () => {
  const d = page("token-activity-1.json");
  d.items[0].events[0].parameters.push({ name: "scope", value: "calendar.readonly" });
  return { ...d, nextPageToken: "a2" };
};

const routes = (): Record<string, unknown> => ({
  [`GET ${USERS}`]: { users: [{ id: "104000000000000000001" }], nextPageToken: "u2" },
  [`GET ${USERS}&pageToken=u2`]: { users: [{ id: "104000000000000000002" }] },
  [`GET ${D}/users/104000000000000000001/tokens`]: page("tokens-1.json"),
  [`GET ${D}/users/104000000000000000001/asps`]: page("asps-1.json"),
  [`GET ${D}/users/104000000000000000002/tokens`]: page("tokens-2.json"),
  [`GET ${D}/users/104000000000000000002/asps`]: { kind: "admin#directory#asps", etag: "\"e\"" },
  [`GET ${ACT}`]: activity(),
  [`GET ${ACT}&pageToken=a2`]: { kind: "admin#reports#activities" },
});

test("a pull reads user ids only, each user's tokens and app passwords, and token activity cut to time and client", async () => {
  const r = routes();
  const rec = recordingFetch(r);
  const { doc, warnings } = await pullSnapshot("google-workspace:contoso", CONFIG, NOW, { fetch: rec.fetch, env: { NHI_GWS_TOKEN: TOKEN } });
  assert.deepEqual([rec.unexpected, warnings], [[], []]);
  assert.deepEqual(rec.seen.map((s) => `${s.method} ${s.url}`), Object.keys(r));
  for (const s of rec.seen) assert.equal(s.headers.authorization, `Bearer ${TOKEN}`);
  assert.deepEqual(doc.identities.map((i) => [i.displayName, i.lastUsedAt]), [
    ["Acme Drive Export", null], ["Contoso Calendar Sync", "2026-11-01T09:00:00.000Z"], ["old scanner (dana.owner@contoso.example)", null],
  ]);
  const text = JSON.stringify(doc);
  assert.ok(!text.includes(TOKEN) && !text.includes("calendar.events.list"), "the token and what an app called aren't kept");
});

test("without the Reports scope the sync goes on with a note; backup codes, other hosts and bad config are refused", async () => {
  const r = routes();
  r[`GET ${ACT}`] = new Response("{}", { status: 403 });
  delete r[`GET ${ACT}&pageToken=a2`];
  const { doc, warnings } = await pullSnapshot("google-workspace:contoso", CONFIG, NOW, { fetch: recordingFetch(r).fetch, env: { NHI_GWS_TOKEN: TOKEN } });
  assert.match(warnings[0], /skipped token activity: Google Workspace answered 403/);
  assert.equal(doc.identities[0].usageLevel, "none");
  const client = new ReadOnlyClient(workspaceLive.policy(CONFIG), { fetch: recordingFetch({}).fetch });
  await assert.rejects(client.get(`${D}/users/1/verificationCodes`, {}), /credential-retrieval path/);
  await assert.rejects(client.get("https://oauth2.googleapis.com/token", {}), /host not allowed/);
  assert.throws(() => workspaceLive.policy({ accessToken: "env:T", customer: "../x" }), /customer/);
  assert.throws(() => workspaceLive.policy({}), /accessToken/);
});
