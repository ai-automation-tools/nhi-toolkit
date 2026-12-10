import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { oneIdentityManagerMapper, validateInventory, type InputFile } from "../src/index.ts";

// Fictional One Identity Manager. Planted: `svc-legacy-sql` is privileged, has no identity (so no
// owner) and has never logged on; build-agent-07 is a machine identity owned by a leaver. Dana's
// own account is a person's and is dropped.
const DIR = new URL("./fixtures/one-identity-manager/", import.meta.url);
const files = (): InputFile[] => readdirSync(DIR).map((name) => ({ name, content: readFileSync(new URL(name, DIR), "utf8") }));

test("service accounts and machine identities, with their manager as owner, groups in effect, last logon and AD keys", () => {
  const ids = oneIdentityManagerMapper.parse(files());
  assert.deepEqual(ids.map((i) => [i.id, i.kind, i.displayName, i.owner, i.lastUsedAt]), [
    ["one-identity-manager:account/a-0101", "service-account", "svc-backup", { name: "Dana Owner", email: "dana.owner@contoso.example", active: true }, "2026-11-01T03:00:00.000Z"],
    ["one-identity-manager:account/a-0201", "privileged-account", "svc-legacy-sql", null, null],
    ["one-identity-manager:person/p-0102", "service-account", "build-agent-07", { name: "Pat Leaver", email: "pat.leaver@contoso.example", active: false }, undefined],
  ]);
  assert.deepEqual(ids.map((i) => i.grants!.map((g) => [g.permission, g.access])), [[["group:Backup Operators", "admin"]], [["group:SQL Readers", "other"]], []]);
  assert.deepEqual(ids[0].correlationKeys, ["dn:cn=svc-backup,ou=service,dc=contoso,dc=example", "sid:S-1-5-21-1000-2000-3000-1101", "upn:svc-backup@contoso.example"]);
  assert.equal(validateInventory({ schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities: ids }), null);
});

test("a page with a password column is refused", () => {
  const bad = { name: "person-9.json", content: JSON.stringify([{ values: { UID_Person: "x", CentralPassword: "" } }]) };
  assert.throws(() => oneIdentityManagerMapper.parse([bad]), /password column/);
});
