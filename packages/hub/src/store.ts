// Snapshots on disk: $NHI_HOME/snapshots/<connector>/<name>/<syncedAt>.json, append-only, the
// last KEEP per instance. Folders are created owner-only (0700) and files 0600; Windows ignores
// POSIX modes, so there the user profile's ACL is the boundary.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { formatSchemaError, InventoryError, readJson, validateInventory, type Inventory } from "@nhi-toolkit/core";

export const KEEP = 30;
const INSTANCE = /^([a-z0-9-]+):([A-Za-z0-9._-]+)$/;

export const nhiHome = (env: NodeJS.ProcessEnv = process.env) => env.NHI_HOME || join(homedir(), ".nhi");

/** `<connector>:<name>`, both safe as folder names. */
export function parseInstance(instance: string): { connector: string; name: string } {
  const m = INSTANCE.exec(instance);
  if (!m) throw new InventoryError(`instance must be <connector>:<name>, e.g. entra:contoso (letters, digits, '.', '_' or '-'), not ${JSON.stringify(instance)}`);
  return { connector: m[1], name: m[2] };
}

const dirOf = (home: string, instance: string) => {
  const { connector, name } = parseInstance(instance);
  return join(home, "snapshots", connector, name);
};

/** Writes one snapshot and drops the oldest beyond KEEP. Returns its path. */
export function writeSnapshot(home: string, instance: string, doc: Inventory): string {
  const dir = dirOf(home, instance);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, `${doc.generatedAt.replace(/[:.]/g, "-")}.json`);
  writeFileSync(path, `${JSON.stringify(doc, null, 2)}\n`, { mode: 0o600, flag: "wx" });
  for (const old of snapshotFiles(dir).slice(0, -KEEP)) rmSync(join(dir, old));
  return path;
}

// ISO times sort as text, so the newest snapshot is last.
const snapshotFiles = (dir: string) => readdirSync(dir).filter((n) => n.endsWith(".json")).sort();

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
