// Export files in, one schema v0.1 inventory out. Each file goes to the one adapter that
// reads its shape; a file no adapter reads is refused by name.
import { awsAdapter } from "./aws.ts";
import { entraAdapter } from "./entra.ts";
import { inventoryAdapter, InventoryError, isoTime, readJson, type Adapter, type SdtExtensions } from "./inventory.ts";
import { oktaAdapter } from "./okta.ts";
import { formatSchemaError, validateInventory } from "@nhi-toolkit/core";
import type { InputFile, Inventory } from "@nhi-toolkit/core";
import { VERSION } from "./version.ts";

export const EXPORT_ADAPTERS: Adapter[] = [awsAdapter, entraAdapter, oktaAdapter];

/** The export adapter that reads this file, or null (an inventory, or something unknown). */
export function exportAdapterFor(file: InputFile): Adapter | null {
  const doc = readJson(file);
  return inventoryAdapter.accepts(doc) ? null : (EXPORT_ADAPTERS.find((a) => a.accepts(doc)) ?? null);
}

/**
 * The file the Entra ID and Okta export scripts (docs site, "Export your data") write, `{"exportedAt": "<ISO time>"}`,
 * because neither platform's responses record when they were taken.
 */
export const EXPORT_TIME_FILE = "exported-at.json";
const exportedAt = (doc: unknown) => {
  const v = typeof doc === "object" && doc !== null && !Array.isArray(doc) ? (doc as { exportedAt?: unknown }).exportedAt : undefined;
  return typeof v === "string" && v !== "" ? v : null;
};

/**
 * Builds an inventory from export files. Every window ends at the earliest time any file
 * records for when its data was taken, and at `now` only when none records one (or a recorded
 * one is later), so re-running on an export nobody refreshed gives the answer it gave on the day.
 */
export function importExports(files: InputFile[], now: Date): InputFile {
  const groups = new Map<Adapter, InputFile[]>();
  const times: string[] = [];
  for (const file of files) {
    const marked = exportedAt(readJson(file));
    if (marked !== null) {
      times.push(isoTime(marked, file.name)!);
      continue;
    }
    const adapter = exportAdapterFor(file);
    if (!adapter) {
      throw new InventoryError(`${file.name}: not an AWS, Entra or Okta export this tool reads; pass one inventory on its own, or export files only`);
    }
    groups.set(adapter, [...(groups.get(adapter) ?? []), file]);
  }
  for (const [adapter, group] of groups) times.push(...(adapter.dataTimes?.(group) ?? []));
  const recorded = times.sort()[0];
  const asOf = recorded && Date.parse(recorded) < now.getTime() ? new Date(recorded) : now;
  const ext: SdtExtensions & Required<Pick<SdtExtensions, "sources" | "awsRecommendations" | "oktaReadOnly">> = {
    ...(recorded ? { dataTime: asOf.toISOString() } : {}),
    sources: {},
    awsRecommendations: {},
    oktaReadOnly: {},
  };
  const doc: Inventory = {
    schemaVersion: "0.1",
    generatedAt: asOf.toISOString(),
    producer: { name: "scope-drift-trimmer", version: VERSION },
    identities: [...groups].flatMap(([adapter, group]) => {
      const e = adapter.extensions?.(group, asOf);
      Object.assign(ext.sources, e?.sources);
      Object.assign(ext.awsRecommendations, e?.awsRecommendations);
      Object.assign(ext.oktaReadOnly, e?.oktaReadOnly);
      return adapter.parse(group, asOf);
    }),
  };
  if (Object.keys(ext.awsRecommendations).length === 0) delete (ext as SdtExtensions).awsRecommendations;
  if (Object.keys(ext.oktaReadOnly).length === 0) delete (ext as SdtExtensions).oktaReadOnly;
  doc.x = { "scope-drift-trimmer": ext };
  const err = validateInventory(doc);
  if (err) throw new InventoryError(`imported inventory failed schema validation: ${formatSchemaError(err)}`);
  return { name: files.map((f) => f.name).join(", "), content: JSON.stringify(doc) };
}
