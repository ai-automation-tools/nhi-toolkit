import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clean, describeSchemaError, formatSchemaError, INVENTORY_SCHEMA, INVENTORY_SCHEMA_V02, looksLikeSecret, SUPPORTED_KEYWORDS,
  validateInventory,
} from "../src/index.ts";

const EMPTY = { schemaVersion: "0.1", generatedAt: "2026-12-10T00:00:00Z", producer: { name: "t", version: "0" }, identities: [] };
const IDENTITY = { id: "github:1", kind: "ai-agent", platform: "github", displayName: "bot", status: "active" };

test("the validator supports every keyword either schema uses", () => {
  const unsupported = new Set<string>();
  const walk = (node: unknown, inPropertyMap: boolean) => {
    if (Array.isArray(node)) return node.forEach((n) => walk(n, false));
    if (typeof node !== "object" || node === null) return;
    for (const [key, value] of Object.entries(node)) {
      if (!inPropertyMap && !SUPPORTED_KEYWORDS.has(key)) unsupported.add(key);
      if (key === "enum" || key === "const" || key === "examples" || key === "required") continue;
      walk(value, key === "properties" || key === "$defs");
    }
  };
  walk(INVENTORY_SCHEMA, false);
  walk(INVENTORY_SCHEMA_V02, false);
  assert.deepEqual([...unsupported], []);
});

test("one error, rendered in each tool's style", () => {
  const missing = validateInventory({ schemaVersion: "0.1", generatedAt: EMPTY.generatedAt, identities: [] })!;
  assert.equal(formatSchemaError(missing), '/ missing required property "producer" (schema #/required)');
  assert.equal(describeSchemaError(missing), "inventory.producer is required");
  const extra = validateInventory({ ...EMPTY, identities: [{ ...IDENTITY, "a/b": 1 }] })!;
  assert.equal(describeSchemaError(extra), "inventory.identities[0].a/b is not allowed");
  const bad = validateInventory({ ...EMPTY, identities: [{ ...IDENTITY, status: "gone" }] })!;
  assert.equal(describeSchemaError(bad), "inventory.identities[0].status must be one of: active, disabled, retired, unknown");
});

test("an email needs a dot in its domain", () => {
  const withOwner = (email: string) => validateInventory({ ...EMPTY, identities: [{ ...IDENTITY, owner: { email } }] });
  assert.equal(withOwner("a@example.com"), null);
  assert.match(withOwner("a@localhost")?.message ?? "", /email/);
  for (const ok of ["a@b.c", "a.b@c..d"]) assert.equal(withOwner(ok), null, ok);
  for (const bad of ["a@.com", "a@com.", "a b@c.d", "a@b@c.d", "@b.c"]) assert.match(withOwner(bad)?.message ?? "", /email/, bad);
});

test("a long dotted email is refused in linear time", { timeout: 5000 }, () => {
  const t = Date.now();
  assert.match(validateInventory({ ...EMPTY, identities: [{ ...IDENTITY, owner: { email: `a@${".".repeat(200000)}@` } }] })?.message ?? "", /email/);
  assert.ok(Date.now() - t < 1000, `took ${Date.now() - t} ms`);
});

test("secret shapes are caught and control characters blanked", () => {
  assert.ok(looksLikeSecret(`ghp_${"FAKE".repeat(9)}`)); // fake, assembled so scanners skip it
  assert.ok(!looksLikeSecret("github:12345"));
  assert.equal(clean("a\u001b[31mb\nc"), "a [31mb c");
});

const V02 = { ...EMPTY, schemaVersion: "0.2" };
const LINKED = {
  ...IDENTITY,
  id: "safeguard:account/42",
  platform: "safeguard",
  kind: "privileged-account",
  source: { instance: "safeguard:prod", connector: "safeguard", nativeId: "42", syncedAt: "2026-12-10T00:00:00Z" },
  correlationKeys: ["dn:CORP\\svc-backup"],
  links: [{ rel: "same-as", target: "azure-entra:sp/1" }],
  provenance: [{ field: "owner", source: "identityiq:corp" }],
  usageLevel: "proxy",
  credentials: [{ id: "pw", type: "password", managedBy: "safeguard:prod", vaultRef: "asset/srv01/svc-backup", rotationPolicy: "every 30 days" }],
};

test("v0.2 accepts every v0.1 document relabeled, and its own optional fields", () => {
  assert.equal(validateInventory(V02), null);
  assert.equal(validateInventory({ ...V02, identities: [LINKED] }), null);
  const sync = { instance: "safeguard:prod", connector: "safeguard", mode: "file", startedAt: "2026-12-10T00:00:00Z", complete: false, counts: { identities: 1 }, error: "page 3 timed out" };
  assert.equal(validateInventory({ ...V02, syncs: [sync] }), null);
  const finding = { id: "f", identityId: LINKED.id, ruleId: "t/r", severity: "high", title: "t", owaspNhi: ["NHI7"] };
  assert.equal(validateInventory({ ...V02, identities: [LINKED], findings: [finding] }), null);
});

test("v0.2 fields stay invalid in a v0.1 document, and v0.2 still checks them", () => {
  assert.equal(validateInventory({ ...EMPTY, identities: [{ ...LINKED, kind: "bot" }] })?.instancePath, "/identities/0/platform");
  assert.equal(validateInventory({ ...EMPTY, identities: [{ ...IDENTITY, usageLevel: "proxy" }] })?.message, 'unknown property "usageLevel"');
  assert.equal(describeSchemaError(validateInventory({ ...V02, identities: [{ ...LINKED, links: [{ rel: "owns", target: "x:1" }] }] })!),
    "inventory.identities[0].links[0].rel must be one of: same-as, vaulted-by, governed-by, used-by");
  assert.match(validateInventory({ ...V02, identities: [{ ...LINKED, platform: "Safe Guard" }] })?.message ?? "", /must match/);
  assert.equal(describeSchemaError(validateInventory({ ...V02, syncs: [{ instance: "a:b", connector: "a", startedAt: "2026-12-10T00:00:00Z" }] })!),
    "inventory.syncs[0].complete is required");
  assert.equal(describeSchemaError(validateInventory({ ...EMPTY, schemaVersion: "0.9" })!), 'inventory.schemaVersion must be "0.1"');
});
