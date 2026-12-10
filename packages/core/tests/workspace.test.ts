import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { workspaceScopeAccess as scopeAccess, validateInventory, workspaceMapper, type InputFile } from "../src/index.ts";

// Fictional domain. Planted: "Acme Drive Export" holds full Drive and admin directory scopes from two
// users and has no call in the activity log; Dana's app password from 2020 was never used.
const DIR = new URL("./fixtures/google-workspace/", import.meta.url);
const files = (): InputFile[] => readdirSync(DIR).map((name) => ({ name, content: readFileSync(new URL(name, DIR), "utf8") }));
const AUTH = "https://www.googleapis.com/auth/";

test("OAuth grants fold into one third-party app per client, with the union of scopes and last use", () => {
  const ids = workspaceMapper.parse(files());
  assert.deepEqual(ids.map((i) => [i.id, i.kind, i.lastUsedAt, i.tags]), [
    ["google-workspace:app/111111111111-fakeexportapp.apps.googleusercontent.com", "oauth-app", null, ["third-party", "users:2"]],
    ["google-workspace:app/222222222222-fakecalendar.apps.googleusercontent.com", "oauth-app", "2026-11-01T09:00:00.000Z", ["third-party", "users:1"]],
    ["google-workspace:asp/dana.owner@contoso.example/7", "api-key", null, ["app-password"]],
  ]);
  assert.deepEqual(ids[0].grants!.map((g) => [g.permission.replace(AUTH, ""), g.access]), [["admin.directory.user", "admin"], ["drive", "write"], ["userinfo.email", "read"]]);
  assert.deepEqual(ids[2].credentials, [{ id: "asp/7", type: "password", location: "platform", createdAt: "2020-09-13T12:26:40.000Z", expiresAt: null, lastUsedAt: null }]);
  assert.deepEqual(ids[2].owner, { name: "dana.owner@contoso.example", email: "dana.owner@contoso.example" });
  assert.equal(validateInventory({ schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities: ids }), null);
});

test("without the activity log no app's use is judged; a page with backup codes is refused", () => {
  const ids = workspaceMapper.parse(files().filter((f) => !f.name.startsWith("token-activity")));
  assert.deepEqual(ids.slice(0, 2).map((i) => [i.lastUsedAt, i.usageLevel]), [[undefined, "none"], [undefined, "none"]]);
  const codes = { name: "codes.json", content: JSON.stringify({ kind: "admin#directory#verificationCodesList", items: [{ verificationCode: "12345678", userId: "x" }] }) };
  assert.throws(() => workspaceMapper.parse([codes]), /backup code/);
  assert.deepEqual([`${AUTH}gmail.readonly`, "https://mail.google.com/", `${AUTH}cloud-platform`, "openid"].map(scopeAccess), ["read", "admin", "admin", "read"]);
});
