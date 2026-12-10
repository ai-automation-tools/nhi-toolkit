import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clean, describeSchemaError, formatSchemaError, INVENTORY_SCHEMA, looksLikeSecret, SUPPORTED_KEYWORDS, validateInventory,
} from "../src/index.ts";

const EMPTY = { schemaVersion: "0.1", generatedAt: "2026-12-10T00:00:00Z", producer: { name: "t", version: "0" }, identities: [] };
const IDENTITY = { id: "github:1", kind: "ai-agent", platform: "github", displayName: "bot", status: "active" };

test("the validator supports every keyword the schema uses", () => {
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
});

test("secret shapes are caught and control characters blanked", () => {
  assert.ok(looksLikeSecret(`ghp_${"FAKE".repeat(9)}`)); // fake, assembled so scanners skip it
  assert.ok(!looksLikeSecret("github:12345"));
  assert.equal(clean("a\u001b[31mb\nc"), "a [31mb c");
});
