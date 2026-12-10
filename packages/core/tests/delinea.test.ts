import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { delineaMapper, validateInventory, type InputFile } from "../src/index.ts";

// Fictional Secret Server. Planted: `legacy-ftp-admin` isn't rotated, its heartbeat fails, it's out
// of sync, checked out and has no owner of its own (it inherits its folder's permissions).
const DIR = new URL("./fixtures/delinea/", import.meta.url);
const files = (): InputFile[] => readdirSync(DIR).map((name) => ({ name, content: readFileSync(new URL(name, DIR), "utf8") }));

test("each secret summary becomes a privileged account with its rotation, owner and state", () => {
  const ids = delineaMapper.parse(files());
  assert.deepEqual(ids.map((i) => [i.id, i.displayName, i.owner, i.credentials![0].rotationPolicy, i.tags]), [
    ["delinea:secret/101", "svc-sql (CONTOSO)", { name: "Dana Owner" }, "auto", ["template:Active Directory Account", "folder:\\Service Accounts\\Databases"]],
    ["delinea:secret/102", "legacy-ftp-admin", undefined, "manual", ["template:Unix Account (SSH)", "folder:\\Infrastructure", "heartbeat:Failed", "out-of-sync", "checked-out"]],
  ]);
  assert.equal(ids[0].createdAt, "2023-04-02T10:00:00.000Z");
  assert.equal(validateInventory({ schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities: ids }), null);
});

test("a full secret with items, or a permissions page that doesn't name its secret, is refused", () => {
  const full = { name: "secrets-9.json", content: JSON.stringify({ records: [{ id: 1, name: "x", secretTemplateId: 1, items: [{ slug: "password", itemValue: "fake" }] }] }) };
  assert.throws(() => delineaMapper.parse([full]), /items or a password/);
  const perms = { name: "perms.json", content: readFileSync(new URL("secret-permissions-101.json", DIR), "utf8") };
  assert.throws(() => delineaMapper.parse([perms]), /secret-permissions-<secretId>/);
});
