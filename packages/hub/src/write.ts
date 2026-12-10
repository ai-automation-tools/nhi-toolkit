// Snapshots on disk, write side: append-only, the last KEEP per instance. Folders are created
// owner-only (0700) and files 0600; Windows ignores POSIX modes, so there the user profile's ACL
// is the boundary.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Inventory } from "@nhi-toolkit/core";
import { dirOf, snapshotFiles } from "./store.ts";

export const KEEP = 30;

/** Writes one snapshot and drops the oldest beyond KEEP. Returns its path. */
export function writeSnapshot(home: string, instance: string, doc: Inventory): string {
  const dir = dirOf(home, instance);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, `${doc.generatedAt.replace(/[:.]/g, "-")}.json`);
  writeFileSync(path, `${JSON.stringify(doc, null, 2)}\n`, { mode: 0o600, flag: "wx" });
  for (const old of snapshotFiles(dir).slice(0, -KEEP)) rmSync(join(dir, old));
  return path;
}

