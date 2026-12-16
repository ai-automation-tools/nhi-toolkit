// Export files in, one schema v0.1 inventory out. Each file goes to the one core mapper that
// reads its shape; a file no mapper reads is refused by name.
import { inventoryAdapter, InventoryError, isoTime, readJson, type SdtExtensions } from "./inventory.ts";
import { awsMapper, entraMapper, exportedAt, formatSchemaError, githubMapper, oktaMapper, validateInventory } from "@nhi-toolkit/core";
import type { Identity, InputFile, Inventory, Mapper } from "@nhi-toolkit/core";
import { VERSION } from "./version.ts";

// The mappers write v0.2's correlation fields; this tool's own import stays v0.1, and
// linking across sources is the hub's job.
const V02_ONLY = new Set(["correlationKeys", "links", "usageLevel", "provenance", "source"]);
/** Kinds v0.1 has; a v0.2 kind (an Okta API token's `api-key`) is written as `other`. */
const V01_KINDS = new Set(["ai-agent", "service-account", "bot", "ci-job", "mcp-server", "oauth-app", "workload", "other"]);
const v01 = (i: Identity): Identity => ({
  ...(Object.fromEntries(Object.entries(i).filter(([k]) => !V02_ONLY.has(k))) as unknown as Identity),
  kind: V01_KINDS.has(i.kind) ? i.kind : "other",
});

/**
 * GitHub App installations only (GET /orgs/{org}/installations): core's mapper also reads
 * member-owned tokens, SSO credentials and deploy keys, which this tool leaves out.
 */
const githubInstallations: Mapper = {
  ...githubMapper,
  accepts: (doc) => typeof doc === "object" && doc !== null && Array.isArray((doc as { installations?: unknown }).installations),
};

export const EXPORT_ADAPTERS: Mapper[] = [awsMapper, entraMapper, githubInstallations, oktaMapper];

/** The export adapter that reads this file, or null (an inventory, or something unknown). */
export function exportAdapterFor(file: InputFile): Mapper | null {
  const doc = readJson(file);
  return inventoryAdapter.accepts(doc) ? null : (EXPORT_ADAPTERS.find((a) => a.accepts(doc)) ?? null);
}

// The Entra ID and Okta export scripts (docs site, "Export your data") write core's
// EXPORT_TIME_FILE beside the pages.
export { EXPORT_TIME_FILE } from "@nhi-toolkit/core";

/**
 * Builds an inventory from export files. Every window ends at the earliest time any file
 * records for when its data was taken, and at `now` only when none records one (or a recorded
 * one is later), so re-running on an export nobody refreshed gives the answer it gave on the day.
 */
export function importExports(files: InputFile[], now: Date): InputFile {
  const groups = new Map<Mapper, InputFile[]>();
  const times: string[] = [];
  for (const file of files) {
    const marked = exportedAt(readJson(file));
    if (marked !== null) {
      times.push(isoTime(marked, file.name)!);
      continue;
    }
    const adapter = exportAdapterFor(file);
    if (!adapter) {
      throw new InventoryError(`${file.name}: not an AWS, Entra ID, GitHub App installations or Okta export this tool reads; pass one inventory on its own, or export files only`);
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
      const e = adapter.notes?.(group, asOf);
      Object.assign(ext.sources, e?.sources);
      Object.assign(ext.awsRecommendations, e?.awsRecommendations);
      Object.assign(ext.oktaReadOnly, e?.oktaReadOnly);
      const identities = adapter.parse(group, asOf).map(v01);
      // A mapper without per-identity notes (GitHub): each identity came from its group's files.
      for (const i of identities) ext.sources[i.id] ??= group.map((f) => f.name);
      return identities;
    }),
  };
  if (Object.keys(ext.awsRecommendations).length === 0) delete (ext as SdtExtensions).awsRecommendations;
  if (Object.keys(ext.oktaReadOnly).length === 0) delete (ext as SdtExtensions).oktaReadOnly;
  doc.x = { "scope-drift-trimmer": ext };
  const err = validateInventory(doc);
  if (err) throw new InventoryError(`imported inventory failed schema validation: ${formatSchemaError(err)}`);
  return { name: files.map((f) => f.name).join(", "), content: JSON.stringify(doc) };
}
