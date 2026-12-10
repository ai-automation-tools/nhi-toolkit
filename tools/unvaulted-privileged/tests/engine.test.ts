import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { entraMapper, linkIdentities, safeguardMapper, validateInventory, type Identity, type InputFile, type Inventory } from "@nhi-toolkit/core";
import { analyze, RULE } from "../src/engine.ts";

// Core's fictional Entra and Safeguard pages, plus one directory account that Safeguard vaults.
const pages = (dir: string): InputFile[] => {
  const d = new URL(`../../../packages/core/tests/fixtures/${dir}/`, import.meta.url);
  return readdirSync(d).filter((n) => n !== "exported-at.json").map((name) => ({ name, content: readFileSync(new URL(name, d), "utf8") }));
};
const src = (ids: Identity[], instance: string) => ids.map((i) => ({ ...i, source: { instance, connector: instance.split(":")[0] } }));
const AD_SQL: Identity = {
  id: "ad:user/1105", kind: "service-account", platform: "ad", displayName: "CONTOSO\\svc-sql", status: "active",
  grants: [{ id: "g1", resource: "group/Domain Admins", permission: "member", access: "admin" }],
  correlationKeys: ["sid:S-1-5-21-1000-2000-3000-1105"], source: { instance: "csv:ad", connector: "csv" },
};
const estate = (withPam = true): Inventory => ({
  schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" },
  identities: linkIdentities([
    ...src(entraMapper.parse(pages("entra-graph"), new Date("2026-11-05T00:00:00Z")), "entra:contoso"),
    ...(withPam ? src(safeguardMapper.parse(pages("safeguard")), "safeguard:prod") : []),
    AD_SQL,
  ]),
});

test("a privileged identity with a secret and no vaulted-by link is reported; a vaulted one isn't", () => {
  const doc = estate();
  assert.equal(validateInventory(doc), null);
  const r = analyze(doc);
  assert.deepEqual(r.findings.map((f) => [f.identityId, f.severity, f.ruleId]), [["azure-entra:sp/9a1b2c3d-0000-4000-8000-00000000b001", "high", RULE]]);
  assert.match(r.findings[0].title, /"svc-invoice-export" is vaulted nowhere/);
  assert.match(r.findings[0].evidence!, /Directory\.ReadWrite\.All.*application\/passwordCredential.*No vaulted-by link to safeguard:prod/);
  assert.deepEqual(r.findings[0].owaspNhi, ["NHI7"]);
  assert.deepEqual(r.summary, { privileged: 2, vaulted: 1, unvaulted: 1, pamSources: ["safeguard:prod"] });
  assert.equal(validateInventory({ ...doc, findings: r.findings }), null, "findings are schema-valid");
});

test("without a PAM source it reports nothing and says why", () => {
  const r = analyze(estate(false));
  assert.deepEqual(r.findings, []);
  assert.match(r.notes[0], /No PAM source/);
});
