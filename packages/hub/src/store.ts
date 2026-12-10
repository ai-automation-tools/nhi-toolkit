// Snapshots on disk, read side: $NHI_HOME/snapshots/<connector>/<name>/<syncedAt>.json. The
// writer is write.ts, which `nhi mcp` never loads.
import { readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { formatSchemaError, InventoryError, readJson, validateInventory, type Inventory } from "@nhi-toolkit/core";

const INSTANCE = /^([a-z0-9-]+):([A-Za-z0-9._-]+)$/;

export const nhiHome = (env: NodeJS.ProcessEnv = process.env) => env.NHI_HOME || join(homedir(), ".nhi");

/** `<connector>:<name>`, both safe as folder names. */
export function parseInstance(instance: string): { connector: string; name: string } {
  const m = INSTANCE.exec(instance);
  if (!m) throw new InventoryError(`instance must be <connector>:<name>, e.g. entra:contoso (letters, digits, '.', '_' or '-'), not ${JSON.stringify(instance)}`);
  return { connector: m[1], name: m[2] };
}

export const dirOf = (home: string, instance: string) => {
  const { connector, name } = parseInstance(instance);
  return join(home, "snapshots", connector, name);
};

// ISO times sort as text, so the newest snapshot is last.
export const snapshotFiles = (dir: string) => readdirSync(dir).filter((n) => n.endsWith(".json")).sort();

/** Every instance that has a snapshot, sorted. */
export function instances(home: string): string[] {
  const root = join(home, "snapshots");
  const list = (d: string) => {
    try {
      return readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw e;
    }
  };
  return list(root).flatMap((c) => list(join(root, c)).map((n) => `${c}:${n}`)).filter((i) => INSTANCE.test(i)).sort();
}

/** An instance's snapshot times, oldest first, as their file names without `.json`. */
export function snapshots(home: string, instance: string): string[] {
  try {
    return snapshotFiles(dirOf(home, instance)).map((n) => n.slice(0, -5));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
}

/** Reads and validates one snapshot; `at` is a name from `snapshots`, the newest by default. */
export function readSnapshot(home: string, instance: string, at?: string): Inventory {
  const name = at ?? snapshots(home, instance).at(-1);
  if (!name) throw new InventoryError(`no snapshot for ${instance}; run nhi sync ${instance} --from <dir> first`);
  if (!snapshots(home, instance).includes(name)) throw new InventoryError(`no snapshot ${name} for ${instance}`);
  const file = `${instance} ${name}`;
  const doc = readJson({ name: file, content: readFileSync(join(dirOf(home, instance), `${name}.json`), "utf8") });
  const err = validateInventory(doc);
  if (err) throw new InventoryError(`${file}: ${formatSchemaError(err)}`);
  return doc as Inventory;
}
