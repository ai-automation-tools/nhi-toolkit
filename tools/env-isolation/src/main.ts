// nhi-env-isolation <inventory.json> [--env-map env-map.json] [--json]: reads one inventory document
// (e.g. `nhi export > estate.json`) and prints the findings. Reads no network and writes nothing.
// Exit 0: nothing found. 3: findings. 2: bad input.
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { clean, formatSchemaError, InventoryError, readJson, validateInventory, type Inventory } from "@nhi-toolkit/core";
import { analyze } from "./engine.ts";

const USAGE = "Usage: nhi-env-isolation <inventory.json> [--env-map env-map.json] [--json]";

export function main(argv: string[]): number {
  let values, positionals;
  try {
    ({ values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { json: { type: "boolean" }, "env-map": { type: "string" }, help: { type: "boolean", short: "h" } } }));
  } catch (e) {
    console.error(`nhi-env-isolation: ${(e as Error).message}\n${USAGE}`);
    return 2;
  }
  if (values.help || positionals.length !== 1) return (console.error(USAGE), values.help ? 0 : 2);
  try {
    const doc = readJson({ name: positionals[0], content: readFileSync(positionals[0], "utf8") });
    const err = validateInventory(doc);
    if (err) throw new InventoryError(`${positionals[0]}: ${formatSchemaError(err)}`);
    const map = values["env-map"] ? readJson({ name: values["env-map"], content: readFileSync(values["env-map"], "utf8") }) : {};
    const result = analyze(doc as Inventory, map);
    if (values.json) console.log(JSON.stringify(result, null, 2));
    else {
      for (const n of result.notes) console.log(`Note: ${clean(n)}`);
      for (const f of result.findings) console.log(`${f.severity.padEnd(8)} ${clean(f.identityId)}  ${clean(f.title)}`);
      console.log(`${result.findings.length} finding(s)`);
    }
    return result.findings.length ? 3 : 0;
  } catch (e) {
    if (e instanceof InventoryError || (e as NodeJS.ErrnoException).code === "ENOENT" || /^env map/.test((e as Error).message)) {
      console.error(`nhi-env-isolation: ${clean((e as Error).message)}`);
      return 2;
    }
    throw e;
  }
}
