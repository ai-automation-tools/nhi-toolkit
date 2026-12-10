import { formatSchemaError, InventoryError, readJson, validateInventory } from "@nhi-toolkit/core";
import type { Identity, InputFile, Inventory } from "@nhi-toolkit/core";

export { InventoryError, isoTime, readJson } from "@nhi-toolkit/core";

/** Parses (never evaluates) and validates one inventory document. */
export function parseInventory(file: InputFile): Inventory {
  const data = readJson(file);
  const version = (data as { schemaVersion?: unknown } | null)?.schemaVersion;
  if (typeof data === "object" && data !== null && version !== undefined && version !== "0.1") {
    throw new InventoryError(
      `${file.name}: unsupported schemaVersion ${JSON.stringify(version)}; this tool reads 0.1 (schema #/properties/schemaVersion/const)`,
    );
  }
  const err = validateInventory(data);
  if (err) throw new InventoryError(`${file.name}: ${formatSchemaError(err)}`);
  return data as Inventory;
}

/** What this tool keeps under the document's x["scope-drift-trimmer"]. */
export interface SdtExtensions {
  /**
   * When the data was taken, which ends every observation window. generatedAt stays the time
   * the document was written, so a re-run on this tool's own output keeps the same windows.
   */
  dataTime?: string;
  /** The export files each identity was read from, for evidence. */
  sources?: Record<string, string[]>;
  /** IAM Access Analyzer's recommended policy steps, per identity id. */
  awsRecommendations?: Record<string, AwsRecommendation[]>;
  /** Okta .manage grant ids whose tokens were issued but no mapped write event was logged, per identity id. */
  oktaReadOnly?: Record<string, string[]>;
}

export interface AwsRecommendation {
  action: string;
  existingPolicyId?: string;
  recommendedPolicy?: string;
}

/** Every importer implements this: exported files in, schema v0.1 identities out. */
export interface Adapter {
  name: string;
  /** Whether a parsed file is one this adapter reads. */
  accepts(doc: unknown): boolean;
  /** `asOf` ends the observation window; it defaults to now. */
  parse(files: InputFile[], asOf?: Date): Identity[];
  /** Data for x["scope-drift-trimmer"] that has no place in the schema. */
  extensions?(files: InputFile[], asOf?: Date): SdtExtensions;
  /** The times the export itself records for when its data was taken, as ISO 8601 UTC. */
  dataTimes?(files: InputFile[]): string[];
}

/** Reads inventory documents another suite tool wrote; identities pass through unchanged. */
export const inventoryAdapter: Adapter = {
  name: "inventory",
  accepts: (doc) => typeof doc === "object" && doc !== null && "schemaVersion" in doc,
  parse: (files) => files.flatMap((f) => parseInventory(f).identities),
};
