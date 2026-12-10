import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { catalogJson, connectorCatalog, LABELS } from "../src/catalog.ts";
import { CONNECTORS } from "../src/connectors.ts";

test("every connector is in the catalog, and registry/connectors.json is current", () => {
  assert.deepEqual(Object.keys(LABELS).sort(), Object.keys(CONNECTORS).sort());
  const c = connectorCatalog().connectors;
  assert.deepEqual(c.find((x) => x.id === "csv"), { id: "csv", name: "CSV export", category: "file", modes: ["file"], usage: "none", verified: false });
  assert.deepEqual(c.find((x) => x.id === "aws")?.modes, ["file", "live"]);
  assert.equal(readFileSync(new URL("../registry/connectors.json", import.meta.url), "utf8").replace(/\r\n/g, "\n"), catalogJson(),
    "run node scripts/build-connectors.ts in packages/hub");
});
