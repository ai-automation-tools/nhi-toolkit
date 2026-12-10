import { test } from "node:test";
import assert from "node:assert/strict";
import { validateInventory } from "@nhi-toolkit/core";
import { fixture } from "./helpers.ts";

// The validator's keyword coverage is tested with it, in packages/core.

test("a valid inventory passes", () => {
  assert.equal(validateInventory(JSON.parse(fixture("estate.inventory.json").content)), null);
});

test("the first error carries its instance path and schema path", () => {
  const err = validateInventory(JSON.parse(fixture("invalid.inventory.json").content));
  assert.deepEqual(err && { instancePath: err.instancePath, schemaPath: err.schemaPath }, {
    instancePath: "/identities/0/grants/0/access",
    schemaPath: "#/$defs/grant/properties/access/enum",
  });
});

test("unknown properties, prototype keys and bad formats are rejected", () => {
  const base = JSON.parse(fixture("empty.inventory.json").content);
  assert.equal(validateInventory({ ...base, extra: 1 })?.message, 'unknown property "extra"');
  for (const key of ["constructor", "__proto__", "toString"]) {
    const doc = JSON.parse(`{"${key}": 1, ${JSON.stringify(base).slice(1)}`);
    assert.equal(validateInventory(doc)?.message, `unknown property "${key}"`);
  }
  assert.match(validateInventory({ ...base, generatedAt: "yesterday" })?.message ?? "", /date-time/);
  assert.equal(validateInventory({ ...base, x: [] })?.instancePath, "/x");
});
