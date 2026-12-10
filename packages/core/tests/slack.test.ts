import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { slackMapper, slackScopeAccess, validateInventory, type InputFile } from "../src/index.ts";

// Fictional workspace. Planted: Deploy Bot's scopes grew to admin.users:write; the survey app was
// removed and its bot deleted; an old incoming webhook is still installed. Dana is a person.
const DIR = new URL("./fixtures/slack/", import.meta.url);
const files = (): InputFile[] => readdirSync(DIR).map((name) => ({ name, content: readFileSync(new URL(name, DIR), "utf8") }));

test("each app from its install log and bot user, with its latest scopes, installer and state", () => {
  const ids = slackMapper.parse(files());
  assert.deepEqual(ids.map((i) => [i.id, i.kind, i.displayName, i.status, i.owner?.name, i.createdAt]), [
    ["slack:app/A0FAKEDEPLOY", "bot", "Deploy Bot", "active", "dana", "2023-03-28T10:40:00.000Z"],
    ["slack:app/A0FAKESURVEY", "bot", "Old Survey", "disabled", "dana", "2020-09-13T12:26:40.000Z"],
    ["slack:app/service-1234", "oauth-app", "Incoming WebHooks", "active", "dana", "2017-07-14T02:40:00.000Z"],
  ]);
  assert.deepEqual(ids[0].grants!.map((g) => [g.permission, g.access]), [["admin.users:write", "admin"], ["channels:read", "read"], ["chat:write", "write"]]);
  assert.ok(!JSON.stringify(ids).includes("dana.owner@contoso.example"), "people aren't read");
  assert.equal(validateInventory({ schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities: ids }), null);
  assert.deepEqual(["users:read", "files:write", "incoming-webhook"].map(slackScopeAccess), ["read", "write", "other"]);
});
