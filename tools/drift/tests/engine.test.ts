import { strict as assert } from "node:assert";
import { test } from "node:test";
import { validateInventory, type Grant, type Identity, type Inventory } from "@nhi-toolkit/core";
import { analyze, RULES } from "../src/engine.ts";

const doc = (at: string, identities: Identity[]): Inventory => ({ schemaVersion: "0.2", generatedAt: at, producer: { name: "t", version: "0" }, identities });
const g = (id: string, access: Grant["access"]): Grant => ({ id, resource: "graph", permission: id, access });
const sp = (name: string, grants: Grant[], credentials: Identity["credentials"] = [], status = "active"): Identity =>
  ({ id: `azure-entra:sp/${name}`, kind: "oauth-app", platform: "azure-entra", displayName: name, status, grants, credentials });

test("grants added or raised to write or admin, a new admin identity and a new secret", () => {
  const before = doc("2026-11-01T00:00:00Z", [
    sp("svc-a", [g("User.Read.All", "read"), g("Mail.Send", "write")], [{ id: "k1", type: "api-key" }]),
    sp("svc-b", [g("Sites.Read.All", "read")]),
    sp("svc-gone", [g("Directory.ReadWrite.All", "admin")]),
  ]);
  const after = doc("2026-11-08T00:00:00Z", [
    sp("svc-a", [g("User.Read.All", "admin"), g("Mail.Send", "write"), g("Files.Read.All", "read")], [{ id: "k1", type: "api-key" }, { id: "k2", type: "api-key" }]),
    sp("svc-b", [g("Sites.Read.All", "read"), g("Sites.ReadWrite.All", "write")]),
    sp("svc-new", [g("RoleManagement.ReadWrite.Directory", "admin")]),
    sp("svc-new-off", [g("Directory.ReadWrite.All", "admin")], [], "disabled"),
  ]);
  const r = analyze(before, after);
  assert.deepEqual(r.findings.map((f) => [f.ruleId, f.identityId.split("/")[1], f.severity]), [
    [RULES.admin, "svc-a", "high"],
    [RULES.secret, "svc-a", "low"],
    [RULES.write, "svc-b", "medium"],
    [RULES.identity, "svc-new", "medium"],
  ]);
  assert.equal(r.findings[0].evidence, "User.Read.All on graph was raised from read to admin between 2026-11-01 and 2026-11-08.");
  assert.deepEqual(r.summary, { from: "2026-11-01T00:00:00Z", to: "2026-11-08T00:00:00Z", adminGrants: 1, writeGrants: 1, newPrivileged: 1, newSecrets: 1 });
  assert.equal(validateInventory({ ...after, findings: r.findings }), null);
  assert.deepEqual(analyze(after, after).findings, [], "no change, no drift");
  assert.equal(analyze(doc("2026-11-01T00:00:00Z", []), after).notes.length, 1);
});
