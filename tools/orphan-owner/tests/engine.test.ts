import { strict as assert } from "node:assert";
import { test } from "node:test";
import { linkIdentities, resolveOwners, validateInventory, type Identity, type Inventory } from "@nhi-toolkit/core";
import { analyze, RULES } from "../src/engine.ts";

const rec = (id: string, platform: string, keys: string[], owner?: Identity["owner"], status = "active"): Identity => ({
  id, kind: "service-account", platform, displayName: id.split("/")[1], status, grants: [], correlationKeys: keys,
  source: { instance: `${platform}:x`, connector: platform }, ...(owner !== undefined && { owner }),
});

// Planted: svc-invoice-export's IGA owner has left; svc-batch's sources disagree; svc-tmp has none.
const estate = (): Inventory => {
  const { identities, conflicts } = resolveOwners(linkIdentities([
    rec("azure-entra:sp/svc-invoice-export", "azure-entra", ["appid:a"]),
    rec("identityiq:u/svc-invoice-export", "identityiq", ["appid:a"], { name: "Pat Leaver", email: "pat@example.com", active: false }),
    rec("azure-entra:sp/svc-batch", "azure-entra", ["appid:b"], { name: "Dev Team", email: "dev@example.com" }),
    rec("identityiq:u/svc-batch", "identityiq", ["appid:b"], { name: "Sam Ops", email: "sam@example.com" }),
    rec("aws:role/svc-tmp", "aws", [], null),
    rec("okta:app/svc-old", "okta", [], null, "disabled"),
    rec("github:app/svc-ci", "github", []),
  ]));
  return { schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities, x: { "nhi-hub": { ownerConflicts: conflicts } } };
};

test("no owner, a leaver owner, an unknown owner and a conflict, each once per linked account", () => {
  const doc = estate();
  const r = analyze(doc);
  assert.deepEqual(r.findings.map((f) => [f.ruleId, f.identityId, f.severity]), [
    [RULES.left, "azure-entra:sp/svc-invoice-export", "high"],
    [RULES.none, "aws:role/svc-tmp", "high"],
    [RULES.unknown, "github:app/svc-ci", "low"],
    [RULES.conflict, "azure-entra:sp/svc-batch", "medium"],
  ]);
  assert.match(r.findings[0].evidence!, /Pat Leaver is disabled in identityiq:x/);
  assert.equal(r.findings[3].evidence, "identityiq:x says Sam Ops; azure-entra:x says Dev Team.");
  assert.deepEqual(r.summary, { checked: 4, noOwner: 1, ownerUnknown: 1, ownerLeft: 1, conflicts: 1 });
  assert.equal(validateInventory({ ...doc, findings: r.findings }), null);
});
