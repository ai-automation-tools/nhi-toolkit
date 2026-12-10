// One sync: a source's pages in, one schema v0.2 snapshot out. Pure, so tests and a later live
// pull share it; reading the folder is the CLI's job.
import {
  exportedAt, formatSchemaError, InventoryError, isoTime, looksLikeSecret, readJson, strings, validateInventory,
  type InputFile, type Inventory,
} from "@nhi-toolkit/core";
import { CONNECTORS, type Connector } from "./connectors.ts";
import { parseInstance } from "./store.ts";
import { PRODUCER, REPO, VERSION } from "./version.ts";

/** A page as the mapper reads it: parsed JSON, or the raw text of anything else (a CSV). */
export const pageDoc = (file: InputFile): unknown => (file.name.toLowerCase().endsWith(".json") ? readJson(file) : file.content);

/**
 * Builds the snapshot of `instance` from its exported pages. The data's time is the earliest a
 * page records (an `exported-at.json` included), never later than `now`. Throws InventoryError,
 * and nothing is written, on a page the connector doesn't read, a secret-shaped value or an
 * invalid result.
 */
export function buildSnapshot(
  instance: string, files: InputFile[], now: Date, mode: "file" | "live" = "file", connectors: Record<string, Connector> = CONNECTORS,
): Inventory {
  const { connector: id } = parseInstance(instance);
  const connector = connectors[id];
  if (!connector) throw new InventoryError(`no connector "${id}"; the hub has: ${Object.keys(connectors).join(", ")}`);
  const times: string[] = [];
  const pages: InputFile[] = [];
  for (const file of files) {
    const doc = pageDoc(file);
    const marked = exportedAt(doc);
    if (marked !== null) times.push(isoTime(marked, file.name)!);
    else if (connector.mapper.accepts(doc)) pages.push(file);
    else throw new InventoryError(`${file.name}: not a ${id} page this hub reads`);
  }
  if (pages.length === 0) throw new InventoryError(`no ${id} pages to read`);
  times.push(...(connector.mapper.dataTimes?.(pages) ?? []));
  const recorded = times.sort()[0];
  const asOf = recorded && Date.parse(recorded) < now.getTime() ? new Date(recorded) : now;
  const syncedAt = now.toISOString();
  const identities = connector.mapper.parse(pages, asOf).map((i) => ({
    ...i,
    source: { instance, connector: id, nativeId: i.id.slice(i.id.indexOf(":") + 1), syncedAt },
    usageLevel: i.usageLevel ?? connector.usage,
  }));
  const notes = connector.mapper.notes?.(pages, asOf);
  const missing = connector.mapper.missing?.(pages) ?? null;
  const doc: Inventory = {
    schemaVersion: "0.2",
    generatedAt: syncedAt,
    producer: { name: PRODUCER, version: VERSION, url: REPO },
    identities,
    syncs: [{
      instance,
      connector: id,
      mode,
      startedAt: syncedAt,
      dataTime: recorded ? asOf.toISOString() : null,
      // A partial sync is still stored, but never reports a removal (nhi diff).
      complete: missing === null,
      ...(missing !== null && { error: missing }),
      counts: {
        identities: identities.length,
        grants: identities.reduce((n, i) => n + (i.grants?.length ?? 0), 0),
        credentials: identities.reduce((n, i) => n + (i.credentials?.length ?? 0), 0),
      },
    }],
    ...(notes && Object.keys(notes).length ? { x: { [PRODUCER]: { notes } } } : {}),
  };
  // A mapper keeps metadata only; a secret-shaped value means the export held one. Refuse it,
  // naming the path, never the value.
  for (const [path, s] of strings(doc, "snapshot")) {
    if (looksLikeSecret(s)) throw new InventoryError(`${path} looks like a raw secret; nothing was written`);
  }
  const err = validateInventory(doc);
  if (err) throw new InventoryError(`snapshot failed schema validation: ${formatSchemaError(err)}`);
  return doc;
}
