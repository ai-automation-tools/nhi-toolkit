import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { cyberarkMapper, linkIdentities, validateInventory, type Identity, type InputFile } from "../src/index.ts";

// Fictional Privilege Cloud Accounts pages, two pages joined by nextLink. Planted: `svc-backup`
// is vaulted but not managed by the CPM ("Breaks the nightly backup job").
const DIR = new URL("./fixtures/cyberark/", import.meta.url);
const files = (): InputFile[] => readdirSync(DIR).map((name) => ({ name, content: readFileSync(new URL(name, DIR), "utf8") }));

test("each vaulted account is a privileged account with a pam: key, its Safe and whether the CPM manages it", () => {
  const ids = cyberarkMapper.parse(files());
  assert.deepEqual(ids.map((i) => [i.id, i.displayName, i.correlationKeys]), [
    ["cyberark:account/12_1", "contoso.example/svc-sql", ["pam:contoso.example/svc-sql"]],
    ["cyberark:account/12_2", "contoso.example/svc-backup", ["pam:contoso.example/svc-backup"]],
    ["cyberark:account/14_7", "db01.example.com/root", ["pam:db01.example.com/root"]],
  ]);
  assert.deepEqual(ids.map((i) => [i.credentials![0].type, i.credentials![0].rotationPolicy]), [
    ["password", "cpm"], ["password", "manual: Breaks the nightly backup job"], ["ssh-key", "cpm"],
  ]);
  assert.deepEqual([ids[0].createdAt, ids[0].tags, ids[0].kind, ids[0].usageLevel], ["2025-01-01T00:00:00.000Z", ["safe:Windows-Service-Accounts", "platform:WinDomain"], "privileged-account", "none"]);
  const doc = { schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities: ids };
  assert.equal(validateInventory(doc), null);
});

test("a directory record with the same pam: key is vaulted-by the CyberArk account", () => {
  const ad: Identity = { id: "scim:n-202", kind: "service-account", platform: "identityiq", displayName: "svc-sql", status: "active", correlationKeys: ["pam:contoso.example/svc-sql"], source: { instance: "scim:iga", connector: "scim" } };
  const ca = cyberarkMapper.parse(files()).map((i) => ({ ...i, source: { instance: "cyberark:prod", connector: "cyberark" } }));
  const linked = linkIdentities([ad, ...ca]);
  assert.deepEqual(linked[0].links, [{ rel: "vaulted-by", target: "cyberark:account/12_1" }]);
});

test("a page holding a secret value is refused, and other list pages aren't read as accounts", () => {
  const page = { value: [{ id: "1_1", safeName: "S", userName: "u", address: "a", password: "not-a-real-password" }] };
  assert.throws(() => cyberarkMapper.parse([{ name: "accounts-9.json", content: JSON.stringify(page) }]), /holds a secret value/);
  assert.equal(cyberarkMapper.accepts({ value: [{ id: "x", displayName: "graph page" }] }), false);
});
