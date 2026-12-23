import { formatSchemaError, InventoryError, isoTime, NOTES_KEY, readJson, SCHEMA_VERSIONS, schemaVersionOf, validateInventory } from "@nhi-toolkit/core";
import type { InputFile, Inventory, Mapper, SourceNotes } from "@nhi-toolkit/core";

export { InventoryError, isoTime, readJson } from "@nhi-toolkit/core";

/** Parses (never evaluates) and validates one inventory document. */
export function parseInventory(file: InputFile): Inventory {
  const data = readJson(file);
  const version = (data as { schemaVersion?: unknown } | null)?.schemaVersion;
  if (typeof data === "object" && data !== null && version !== undefined && schemaVersionOf(data) === null) {
    throw new InventoryError(
      `${file.name}: unsupported schemaVersion ${JSON.stringify(version)}; this tool reads ${SCHEMA_VERSIONS.join(" or ")} (schema #/properties/schemaVersion/const)`,
    );
  }
  const err = validateInventory(data);
  if (err) throw new InventoryError(`${file.name}: ${formatSchemaError(err)}`);
  return data as Inventory;
}

/** What this tool keeps under the document's x["scope-drift-trimmer"]: the mappers' notes, plus: */
export interface SdtExtensions extends SourceNotes {
  /**
   * When the data was taken, which ends every observation window. generatedAt stays the time
   * the document was written, so a re-run on this tool's own output keeps the same windows.
   */
  dataTime?: string;
}

const ownExt = (doc: Inventory) => (doc.x?.["scope-drift-trimmer"] ?? {}) as SdtExtensions;

/** The mappers' notes a document carries: a hub export keeps them under its own key. */
export const notesOf = (doc: Inventory): SdtExtensions => ({
  ...((doc.x?.[NOTES_KEY] ?? {}) as { notes?: SourceNotes }).notes,
  ...ownExt(doc),
});

/** When a document's data was taken: its recorded dataTime, else its earliest sync, else generatedAt. */
export function dataTimeOf(doc: Inventory, file: string): string {
  const synced = (doc.syncs ?? []).map((x) => x.dataTime).filter((t): t is string => !!t).sort()[0];
  return isoTime(ownExt(doc).dataTime || synced || doc.generatedAt, file)!;
}

/** Reads inventory documents another suite tool wrote; identities pass through unchanged. */
export const inventoryAdapter: Mapper = {
  name: "inventory",
  accepts: (doc) => typeof doc === "object" && doc !== null && "schemaVersion" in doc,
  parse: (files) => files.flatMap((f) => parseInventory(f).identities),
};
