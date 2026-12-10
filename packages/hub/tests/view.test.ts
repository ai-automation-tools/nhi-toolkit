import { strict as assert } from "node:assert";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DEFAULT_OWNER_PRECEDENCE } from "@nhi-toolkit/core";
import { currentView, ownerPrecedence } from "../src/view.ts";

test("ownership precedence comes from config.json, checked, else the default", () => {
  const home = mkdtempSync(join(tmpdir(), "nhi-view-"));
  assert.equal(ownerPrecedence(home), DEFAULT_OWNER_PRECEDENCE);
  writeFileSync(join(home, "config.json"), JSON.stringify({ ownership: ["directory", "iga"] }));
  assert.deepEqual(ownerPrecedence(home), ["directory", "iga"]);
  writeFileSync(join(home, "config.json"), JSON.stringify({ ownership: ["hr"] }));
  assert.throws(() => currentView(home, new Date()), /config\.json: ownership precedence must list/);
});
