import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { attribute, InventoryError, scimMapper, validateInventory, type InputFile } from "../src/index.ts";

// Fictional IdentityIQ-style SCIM 2.0 pages: five users over two pages (startIndex 1 and 4), two
// of them people. The map picks NHIs by userType (RPA/Bots, Service) and the owner from the
// administrator attribute of IdentityIQ's SCIM user extension (check the URN against your
// server's /scim/v2/Schemas). rpa-invoice-bot has no administrator: owner none.
const DIR = new URL("./fixtures/scim/", import.meta.url);
const files = (): InputFile[] => readdirSync(DIR).filter((n) => n !== "exported-at.json").map((name) => ({ name, content: readFileSync(new URL(name, DIR), "utf8") }));

test("NHIs only, by the mapped attribute, with owner, status, group grants and email keys", () => {
  const ids = scimMapper.parse(files());
  const doc = { schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities: ids };
  assert.equal(validateInventory(doc), null);
  assert.deepEqual(ids.map((i) => [i.id, i.kind, i.status]), [
    ["identityiq:8a00f2", "service-account", "active"],
    ["identityiq:8a00f3", "bot", "active"],
    ["identityiq:8a00f5", "service-account", "disabled"],
  ]);
  const [payroll, rpa, ldap] = ids;
  assert.deepEqual(payroll.owner, { name: "Jane Doe", email: "jane.doe@example.com" }, "a referenced owner gains their email");
  assert.deepEqual(ids.find((i) => i.id === "identityiq:8a00f5")!.owner, { name: "Alex Smith", email: "alex.smith@example.com", active: false }, "an owner disabled in the IGA is a leaver");
  assert.equal(rpa.owner, null, "a mapped owner attribute left empty is none on record");
  assert.deepEqual(payroll.correlationKeys, ["email:svc-payroll-batch@example.com"]);
  assert.deepEqual(payroll.grants, [{ id: "group/g-100", resource: "identityiq:group/Finance Admins", permission: "member", usageKnown: false }]);
  assert.deepEqual(ldap.grants!.map((g) => g.resource), ["identityiq:group/Directory Readers"], "from the user's own groups");
  assert.equal(ldap.createdAt, "2019-06-30T00:00:00.000Z");
  assert.ok(ids.every((i) => i.usageLevel === "none" && i.lastUsedAt === undefined));
  assert.equal(scimMapper.missing!(files()), null);
});

test("a missing page makes the sync partial", () => {
  const short = files().filter((f) => f.name !== "users-2.json");
  assert.equal(scimMapper.missing!(short), "users: 3 of 5 read (a page is missing)");
});

test("attribute paths: case-insensitive, dotted, and schema-URN qualified", () => {
  const u = { UserName: "x", name: { givenName: "G" }, "urn:ietf:params:scim:schemas:extension:enterprise:2.0:User": { manager: { displayName: "M" } } };
  assert.equal(attribute(u, "userName"), "x");
  assert.equal(attribute(u, "name.givenname"), "G");
  assert.equal(attribute(u, "urn:ietf:params:scim:schemas:extension:enterprise:2.0:User:manager.displayName"), "M");
  assert.equal(attribute(u, "nope.deeper"), undefined);
});

test("a missing or bad map is refused", () => {
  const pages = files().filter((f) => f.name !== "scim-map.json");
  const map = JSON.parse(readFileSync(new URL("scim-map.json", DIR), "utf8"));
  const withMap = (m: object) => [...pages, { name: "scim-map.json", content: JSON.stringify(m) }];
  const refuses = (input: InputFile[], message: RegExp) => assert.throws(() => scimMapper.parse(input), (e) => e instanceof InventoryError && message.test(e.message));
  refuses(pages, /exactly one scim-map\.json \(found 0\)/);
  refuses(withMap({ ...map, nhi: { attribute: "userType", kinds: {} } }), /nhi needs an attribute/);
  refuses(withMap({ ...map, nhi: { ...map.nhi, kinds: { Service: "robot" } } }), /unknown kind\(s\) robot/);
  refuses(withMap({ ...map, platform: "IIQ" }), /platform must be lower-case/);
});

test("keys in the map add exact correlation keys; an unknown prefix is refused", () => {
  const pages = files().filter((f) => f.name !== "scim-map.json");
  const map = JSON.parse(readFileSync(new URL("scim-map.json", DIR), "utf8"));
  const withMap = (m: object) => [...pages, { name: "scim-map.json", content: JSON.stringify(m) }];
  const ids = scimMapper.parse(withMap({ ...map, keys: { upn: "userName" } }));
  assert.deepEqual(ids.find((i) => i.id === "identityiq:8a00f2")!.correlationKeys, ["email:svc-payroll-batch@example.com", "upn:svc-payroll-batch"]);
  assert.throws(() => scimMapper.parse(withMap({ ...map, keys: { arn: "userName" } })), /keys maps a prefix/);
});
