import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { salesforceMapper, validateInventory, type InputFile } from "../src/index.ts";

// Fictional org. Planted: `etl-legacy` is API Only through a permission set, sits on a System
// Administrator profile, has no manager and hasn't logged in since January 2025; "Old Survey Sync"
// has no tokens. Pat is a person.
const DIR = new URL("./fixtures/salesforce/", import.meta.url);
const files = (): InputFile[] => readdirSync(DIR).map((name) => ({ name, content: readFileSync(new URL(name, DIR), "utf8") }));

test("API Only and integration-license users become service accounts graded from their profile and permission sets", () => {
  const ids = salesforceMapper.parse(files());
  const users = ids.filter((i) => i.kind === "service-account");
  assert.deepEqual(users.map((i) => [i.displayName, i.owner?.name ?? null, i.lastUsedAt, i.tags]), [
    ["integration@contoso.example.sf", "Dana Owner", "2026-11-04T06:00:00.000Z", ["license:Salesforce Integration", "api-only"]],
    ["etl-legacy@contoso.example.sf", null, "2025-01-10T06:00:00.000Z", ["license:Salesforce", "api-only"]],
  ]);
  assert.deepEqual(users.map((i) => i.grants!.map((g) => [g.permission, g.access])), [
    [["profile:Minimum Access - API Only Integrations", "other"], ["permission-set:Billing_API_Read", "read"]],
    [["profile:System Administrator", "admin"], ["permission-set:API_Only_Users", "other"]],
  ]);
  assert.ok(!JSON.stringify(ids).includes("pat.person"), "people are dropped");
  assert.equal(validateInventory({ schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities: ids }), null);
});

test("connected apps carry their token holders and last use; an app with tokens but no listing is kept", () => {
  const apps = salesforceMapper.parse(files()).filter((i) => i.kind === "oauth-app");
  assert.deepEqual(apps.map((i) => [i.id, i.lastUsedAt, i.tags]), [
    ["salesforce:app/0H4FAKE0000000001", "2026-11-03T12:00:00.000Z", ["users:2"]],
    ["salesforce:app/0H4FAKE0000000002", null, ["users:0"]],
    ["salesforce:app/Salesforce-CLI", "2026-09-01T12:00:00.000Z", ["users:1"]],
  ]);
  const leak = { name: "oauth-tokens-9.json", content: JSON.stringify({ done: true, records: [{ attributes: { type: "OauthToken" }, AppName: "x", AccessToken: "fake" }] }) };
  assert.throws(() => salesforceMapper.parse([leak]), /OAuth token or secret/);
});
