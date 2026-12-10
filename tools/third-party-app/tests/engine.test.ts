import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { githubMapper, validateInventory, type Identity, type Inventory } from "@nhi-toolkit/core";
import { analyze, RULES } from "../src/engine.ts";

const doc = (identities: Identity[]): Inventory => ({ schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities });
const app = (name: string, access: string[], extra: Partial<Identity> = {}): Identity => ({
  id: `azure-entra:sp/${name}`, kind: "oauth-app", platform: "azure-entra", displayName: name, status: "active",
  tags: ["third-party", "publisher:7a7a7a7a-0000-4000-8000-0000000000aa"],
  grants: access.map((a, n) => ({ id: `g${n}`, resource: "graph", permission: `P${n}`, access: a as "read" })), ...extra,
});

test("admin, write and unused vendor apps; own, disabled and read-only ones pass", () => {
  const d = doc([
    app("vendor-admin", ["admin", "write"], { tags: ["third-party", "publisher:7a7a7a7a-0000-4000-8000-0000000000aa", "verified-publisher"] }),
    app("vendor-writer", ["write"], { lastUsedAt: null }),
    app("vendor-reader", ["read"], { lastUsedAt: "2026-11-01T00:00:00Z" }),
    app("vendor-off", ["admin"], { status: "disabled" }),
    app("own-app", ["admin"], { tags: [] }),
  ]);
  const r = analyze(d);
  assert.deepEqual(r.findings.map((f) => [f.ruleId, f.identityId.split("/")[1], f.severity]), [
    [RULES.admin, "vendor-admin", "high"],
    [RULES.write, "vendor-writer", "medium"],
    [RULES.unused, "vendor-writer", "medium"],
  ]);
  assert.match(r.findings[0].evidence!, /published by 7a7a7a7a-0000-4000-8000-0000000000aa \(verified\)\) holds P0\.$/);
  assert.deepEqual(r.summary, { thirdParty: 3, admin: 1, write: 1, unused: 1 });
  assert.equal(validateInventory({ ...d, findings: r.findings }), null);
});

test("over core's GitHub pages: the installation that can write every repo; nothing tagged gives a note", () => {
  const dir = new URL("../../../packages/core/tests/fixtures/github/", import.meta.url);
  const ids = githubMapper.parse(readdirSync(dir).map((name) => ({ name, content: readFileSync(new URL(name, dir), "utf8") })));
  assert.deepEqual(analyze(doc(ids)).findings.map((f) => [f.ruleId, f.identityId]), [[RULES.write, "github:installation/501"]]);
  assert.deepEqual(analyze(doc([])).notes.length, 1);
});
