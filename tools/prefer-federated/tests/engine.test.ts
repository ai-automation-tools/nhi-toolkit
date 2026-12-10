import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { entraMapper, gcpMapper, validateInventory, type Identity, type Inventory, type Mapper } from "@nhi-toolkit/core";
import { analyze, RULES } from "../src/engine.ts";

const NOW = new Date("2026-11-05T00:00:00Z");
const pages = (m: Mapper, dir: string) => {
  const u = new URL(`../../../packages/core/tests/fixtures/${dir}/`, import.meta.url);
  return m.parse(readdirSync(u).filter((n) => n.endsWith(".json")).map((name) => ({ name, content: readFileSync(new URL(name, u), "utf8") })), NOW);
};
const doc = (identities: Identity[]): Inventory => ({ schemaVersion: "0.2", generatedAt: NOW.toISOString(), producer: { name: "t", version: "0" }, identities });

test("over core's Entra and Google Cloud pages: a client secret beside federation, and a user-managed key", () => {
  const d = doc([...pages(entraMapper, "entra-graph"), ...pages(gcpMapper, "gcp")]);
  const r = analyze(d);
  assert.deepEqual(r.findings.map((f) => [f.ruleId, f.identityId, f.severity]), [
    [RULES.redundant, "azure-entra:sp/9a1b2c3d-0000-4000-8000-00000000b001", "high"],
    [RULES.static, "gcp:serviceAccount/legacy-deployer@contoso-prod.iam.gserviceaccount.com", "medium"],
  ]);
  assert.match(r.findings[1].remediation!, /Workload Identity Federation/);
  assert.deepEqual(r.summary, { checked: 5, withSecret: 2, staticSecret: 1, besideFederation: 1 });
  assert.equal(validateInventory({ ...d, findings: r.findings }), null);
});

test("an AWS access key is flagged; certificates, revoked keys, other platforms and disabled identities aren't", () => {
  const rec = (id: string, platform: string, credentials: Identity["credentials"], status = "active"): Identity =>
    ({ id, kind: "service-account", platform, displayName: id, status, credentials });
  const r = analyze(doc([
    rec("aws:user/ci", "aws", [{ id: "AKIA1", type: "access-key" }]),
    rec("azure-entra:sp/cert", "azure-entra", [{ id: "keyCredential/1", type: "certificate" }]),
    rec("aws:user/gone", "aws", [{ id: "AKIA2", type: "access-key", revokedAt: "2026-01-01T00:00:00Z" }]),
    rec("github:pat/1", "github", [{ id: "pat/1", type: "personal-access-token" }]),
    rec("aws:user/off", "aws", [{ id: "AKIA3", type: "access-key" }], "disabled"),
  ]));
  assert.deepEqual(r.findings.map((f) => f.identityId), ["aws:user/ci"]);
  assert.match(r.findings[0].remediation!, /OIDC federation/);
});
