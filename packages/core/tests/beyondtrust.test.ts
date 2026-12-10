import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { beyondtrustMapper, validateInventory, type InputFile } from "../src/index.ts";

// Fictional Password Safe. Planted: `svc-backup` is vaulted but not rotated, last changed in 2023.
const DIR = new URL("./fixtures/beyondtrust/", import.meta.url);
const files = (): InputFile[] => readdirSync(DIR).map((name) => ({ name, content: readFileSync(new URL(name, DIR), "utf8") }));

test("each managed account is a privileged account keyed by system, DN and UPN, with its rotation", () => {
  const ids = beyondtrustMapper.parse(files());
  assert.deepEqual(ids.map((i) => [i.id, i.displayName, i.correlationKeys]), [
    ["beyondtrust:account/1042", "srv01.contoso.example/root", ["pam:srv01.contoso.example/root"]],
    ["beyondtrust:account/2001", "contoso.example/CONTOSO\\svc-sql", ["pam:contoso.example/svc-sql", "dn:cn=svc-sql,ou=service accounts,dc=contoso,dc=example", "upn:svc-sql@contoso.example"]],
    ["beyondtrust:account/2002", "contoso.example/CONTOSO\\svc-backup", ["pam:contoso.example/svc-backup", "dn:cn=svc-backup,ou=service accounts,dc=contoso,dc=example", "upn:svc-backup@contoso.example"]],
  ]);
  assert.deepEqual(ids.map((i) => [i.credentials![0].rotationPolicy, i.credentials![0].rotatedAt]), [
    ["auto: every 30 days", "2026-10-20T23:30:00.000Z"], ["auto: every 90 days", "2026-09-01T02:00:00.000Z"], ["manual", "2023-02-14T10:00:00.000Z"],
  ]);
  assert.deepEqual(ids[1].tags, ["system:contoso.example", "workgroup:3", "api-enabled"]);
  assert.ok(!JSON.stringify(ids).includes("ops@contoso.example"), "ReleaseNotificationEmail is never read");
  assert.equal(validateInventory({ schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities: ids }), null);
});

test("a page holding a credential is refused; a misnamed accounts page too", () => {
  const bad = { name: "managed-accounts-87.json", content: JSON.stringify([{ ManagedAccountID: 1, AccountName: "x", Password: "fake-password" }]) };
  assert.throws(() => beyondtrustMapper.parse([bad]), (e: Error) => /password or credential/.test(e.message) && !e.message.includes("fake-password"));
  assert.throws(() => beyondtrustMapper.parse([{ name: "accounts.json", content: "[{\"ManagedAccountID\":1,\"AccountName\":\"x\"}]" }]), /managed-accounts-/);
  for (const f of files()) assert.equal(beyondtrustMapper.accepts(JSON.parse(f.content)), true, f.name);
});
