import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { linkIdentities, sailpointMapper, validateInventory, type Identity, type InputFile } from "../src/index.ts";

// Fictional ISC v2025 pages. Planted: `svc-report` is owned by Pat Leaver, whose identity is
// TERMINATED; `svc-sql` holds the privileged Domain Admins entitlement; SVC_ETL has no owner;
// `jdoe` is a person (isMachine false) and must not appear; `svc-backup-old` isn't classified but
// ISC recommends it as machine, so it appears tagged unclassified.
const DIR = new URL("./fixtures/sailpoint/", import.meta.url);
const files = (): InputFile[] => readdirSync(DIR).map((name) => ({ name, content: readFileSync(new URL(name, DIR), "utf8") }));
const A = (n: number) => `sailpoint:2c9180858a1b0000000000000000000${n}`;

test("machine accounts only, with owner, leaver, entitlements as grants and directory keys", () => {
  const ids = sailpointMapper.parse(files());
  assert.deepEqual(ids.map((i) => [i.id, i.displayName, i.status, i.tags]), [
    [A(1), "svc-sql", "active", ["source:Active Directory"]],
    [A(3), "SVC_ETL", "active", ["source:Snowflake", "locked", "uncorrelated"]],
    [A(4), "svc-report", "disabled", ["source:Active Directory"]],
    ["sailpoint:2c9180835d2e5168015d32f890ca1599", "svc-backup-old", "disabled", ["source:Active Directory", "unclassified", "recommended:MACHINE/DISCOVERY"]],
  ]);
  assert.deepEqual(ids.map((i) => i.owner), [
    { name: "Dana Owner", email: "dana.owner@contoso.example" },
    null,
    { name: "Pat Leaver", email: "pat.leaver@contoso.example", active: false },
    null,
  ]);
  assert.deepEqual(ids[0].grants!.map((g) => [g.resource, g.permission, g.access]), [
    ["sailpoint:Active Directory/Domain Admins", "memberOf", "admin"],
    ["sailpoint:Active Directory/SQL-Readers", "memberOf", undefined],
  ]);
  assert.deepEqual(ids[0].correlationKeys, [
    "dn:cn=svc-sql,ou=service accounts,dc=contoso,dc=example", "sid:S-1-5-21-1004336348-1177238915-682003330-1601", "upn:svc-sql@contoso.example",
  ]);
  assert.equal(ids[1].correlationKeys, undefined);
  const doc = { schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities: ids };
  assert.equal(validateInventory(doc), null);
});

test("a directory record with the same SID is governed-by the ISC account", () => {
  const ad: Identity = { id: "safeguard:account/9", kind: "privileged-account", platform: "safeguard", displayName: "svc-sql", status: "active", correlationKeys: ["sid:S-1-5-21-1004336348-1177238915-682003330-1601"], source: { instance: "safeguard:prod", connector: "safeguard" } };
  const isc = sailpointMapper.parse(files()).map((i) => ({ ...i, source: { instance: "sailpoint:prod", connector: "sailpoint" } }));
  const linked = linkIdentities([ad, ...isc]);
  assert.deepEqual(linked[0].links, [{ rel: "governed-by", target: A(1) }]);
  assert.deepEqual(linked[1].links, [{ rel: "vaulted-by", target: "safeguard:account/9" }]);
});

test("pages are told apart by shape; an entitlements page must name its account", () => {
  assert.equal(sailpointMapper.accepts([]), true);
  assert.equal(sailpointMapper.accepts({ value: [] }), false);
  assert.equal(sailpointMapper.accepts([{ id: "x" }]), false);
  const ent = readFileSync(new URL("entitlements-2c9180858a1b00000000000000000001.json", DIR), "utf8");
  assert.throws(() => sailpointMapper.parse([{ name: "ents.json", content: ent }]), /entitlements-<accountId>\.json/);
});
