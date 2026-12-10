import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { entraMapper, validateInventory, type Identity, type Inventory } from "@nhi-toolkit/core";
import { analyze, RULES } from "../src/engine.ts";

const doc = (identities: Identity[]): Inventory => ({ schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities });
const sp = (name: string, tags: string[], access = "read", extra: Partial<Identity> = {}): Identity => ({
  id: `azure-entra:sp/${name}`, kind: "oauth-app", platform: "azure-entra", displayName: name, status: "active", tags,
  grants: [{ id: "appRoleAssignment/1", resource: "graph", permission: "Directory.ReadWrite.All", access: access as "read" }], ...extra,
});

test("a person signing in through an app-only identity; admin raises it; untagged and disabled pass", () => {
  const d = doc([
    sp("daemon-admin", ["interactive-use:2026-10-01", "interactive-use:2026-11-02"], "admin"),
    sp("daemon-reader", ["interactive-use:2026-09-30"]),
    sp("quiet", []),
    sp("off", ["interactive-use:2026-11-01"], "admin", { status: "disabled" }),
  ]);
  const r = analyze(d);
  assert.deepEqual(r.findings.map((f) => [f.ruleId, f.identityId.split("/")[1], f.severity]), [
    [RULES.interactive, "daemon-admin", "high"],
    [RULES.interactive, "daemon-reader", "medium"],
  ]);
  assert.match(r.findings[0].evidence!, /last on 2026-11-02\. It holds admin access: Directory\.ReadWrite\.All\.$/);
  assert.deepEqual(r.summary, { checked: 3, interactive: 2 });
  assert.deepEqual(r.notes, []);
  assert.equal(validateInventory({ ...d, findings: r.findings }), null);
});

test("over core's Entra pages: reports-reader's delegated sign-in; nothing tagged gives a note", () => {
  const dir = new URL("../../../packages/core/tests/fixtures/entra-graph/", import.meta.url);
  const ids = entraMapper.parse(readdirSync(dir).map((name) => ({ name, content: readFileSync(new URL(name, dir), "utf8") })), new Date("2026-11-05T00:00:00Z"));
  assert.deepEqual(analyze(doc(ids)).findings.map((f) => [f.ruleId, ids.find((i) => i.id === f.identityId)!.displayName]), [[RULES.interactive, "reports-reader"]]);
  assert.equal(analyze(doc([])).notes.length, 1);
});
