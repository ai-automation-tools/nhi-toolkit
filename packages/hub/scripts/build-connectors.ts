// Writes registry/connectors.json from the hub's connectors. `--check` fails when it's stale.
import { readFileSync, writeFileSync } from "node:fs";
import { catalogJson } from "../src/catalog.ts";

const file = new URL("../registry/connectors.json", import.meta.url);
const want = catalogJson();
if (process.argv.includes("--check")) {
  let have = "";
  try { have = readFileSync(file, "utf8"); } catch { /* missing counts as stale */ }
  if (have !== want) {
    console.error("registry/connectors.json is stale: run node scripts/build-connectors.ts");
    process.exit(1);
  }
} else writeFileSync(file, want);
