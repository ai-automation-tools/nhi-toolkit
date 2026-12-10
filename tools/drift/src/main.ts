// nhi-drift <before.json> <after.json> [--json]: compares two inventories of one source (e.g. two
// files under $NHI_HOME/snapshots/<instance>/) and prints the access that grew. Reads no network
// and writes nothing.
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { clean, formatSchemaError, InventoryError, readJson, validateInventory, type Inventory } from "@nhi-toolkit/core";
import { analyze } from "./engine.ts";

const USAGE = "Usage: nhi-drift <before.json> <after.json> [--json]";

function load(file: string): Inventory {
  const doc = readJson({ name: file, content: readFileSync(file, "utf8") });
  const err = validateInventory(doc);
  if (err) throw new InventoryError(`${file}: ${formatSchemaError(err)}`);
  return doc as Inventory;
}

export function main(argv: string[]): number {
  let values, positionals;
  try {
    ({ values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { json: { type: "boolean" }, help: { type: "boolean", short: "h" } } }));
  } catch (e) {
    console.error(`nhi-drift: ${(e as Error).message}\n${USAGE}`);
    return 2;
  }
  if (values.help || positionals.length !== 2) return (console.error(USAGE), values.help ? 0 : 2);
  try {
    const result = analyze(load(positionals[0]), load(positionals[1]));
    if (values.json) console.log(JSON.stringify(result, null, 2));
    else {
      for (const n of result.notes) console.log(`Note: ${clean(n)}`);
      for (const f of result.findings) console.log(`${f.severity.padEnd(8)} ${clean(f.identityId)}  ${clean(f.title)}`);
      console.log(`${result.findings.length} finding(s)`);
    }
    return 0;
  } catch (e) {
    if (e instanceof InventoryError || (e as NodeJS.ErrnoException).code === "ENOENT") {
      console.error(`nhi-drift: ${clean((e as Error).message)}`);
      return 2;
    }
    throw e;
  }
}
