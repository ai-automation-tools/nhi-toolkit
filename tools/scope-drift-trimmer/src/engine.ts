// The engine: inventory in, inventory with scope-drift-trimmer findings out. No Node
// built-ins here; the browser demo imports this module as-is (ADR-001).
import { exportAdapterFor, importExports } from "./import.ts";
import { InventoryError, isoTime, parseInventory, type SdtExtensions } from "./inventory.ts";
import { runRules, type RuleFinding } from "./rules.ts";
import { formatSchemaError, NOTES_KEY, validateInventory } from "@nhi-toolkit/core";
import type { Finding, InputFile, Inventory, Severity, SourceNotes } from "@nhi-toolkit/core";
import { VERSION } from "./version.ts";

export const PRODUCER = "scope-drift-trimmer";
export const SEVERITIES: Severity[] = ["critical", "high", "medium", "low", "info"];
const rank = (s: Severity) => SEVERITIES.length - SEVERITIES.indexOf(s);

export interface Analysis {
  /** The output document, schema-valid. */
  document: Inventory;
  /** This run's findings, most severe first, with the grant ids each one calls unused. */
  findings: RuleFinding[];
  summary: string;
}

/**
 * Analyzes one inventory file, or a set of AWS, Entra, GitHub and Okta export files (imported first).
 * Windows end at the data's time: x["scope-drift-trimmer"].dataTime, else the input's
 * generatedAt, never later than `now`. Throws InventoryError on an invalid input or output.
 */
export function analyze(input: InputFile | InputFile[], opts: { now?: Date } = {}): Analysis {
  const files = Array.isArray(input) ? input : [input];
  if (files.length === 0) throw new InventoryError("no input files");
  const now = opts.now ?? new Date();
  const imported = files.length > 1 || exportAdapterFor(files[0]) !== null;
  return analyzeInventory(imported ? importExports(files, now) : files[0], now, imported);
}

function analyzeInventory(file: InputFile, now: Date, imported: boolean): Analysis {
  const input = parseInventory(file);
  const ext = (input.x?.[PRODUCER] ?? {}) as SdtExtensions;
  // A hub export keeps the mappers' notes under its own key, and each source's data time in syncs.
  const hub = ((input.x?.[NOTES_KEY] ?? {}) as { notes?: SourceNotes }).notes ?? {};
  const notes = { ...hub, ...ext };
  const synced = (input.syncs ?? []).map((x) => x.dataTime).filter((t): t is string => !!t).sort()[0];
  const recorded = ext.dataTime || synced || input.generatedAt;
  const dataTime = new Date(Math.min(Date.parse(isoTime(recorded, file.name)!), now.getTime())).toISOString();
  const ctx = { asOf: Date.parse(dataTime), source: file.name, sources: notes.sources, awsRecommendations: notes.awsRecommendations, oktaReadOnly: notes.oktaReadOnly };
  const previous = new Map(
    (input.findings ?? []).filter((f) => f.ruleId.startsWith(`${PRODUCER}/`)).map((f) => [f.id, f]),
  );
  const findings = input.identities
    .flatMap((identity) => runRules(identity, ctx))
    // A reviewer's verdict on an earlier run's finding (accepted-risk, false-positive) sticks.
    .map((f) => ({ ...f, status: previous.get(f.id)?.status ?? f.status }))
    .sort((a, b) => rank(b.severity) - rank(a.severity));

  const document: Inventory = {
    ...input,
    generatedAt: now.toISOString(),
    producer: { name: PRODUCER, version: VERSION },
    identities: input.identities,
    // generatedAt is this write; the data's time is kept so a re-run ends its windows there too.
    x: { ...input.x, [PRODUCER]: { ...ext, dataTime } },
    findings: [
      ...(input.findings ?? []).filter((f) => !f.ruleId.startsWith(`${PRODUCER}/`)),
      ...findings.map(toFinding),
    ],
  };
  const err = validateInventory(document);
  if (err) throw new InventoryError(`output failed schema validation: ${formatSchemaError(err)}`);
  const note = imported && !ext.dataTime
    ? "Windows end at this run's time: no export file records when its data was taken (the export scripts at https://nhi-toolkit.ai-automation-tools.dev/docs/scope-drift-trimmer-exports.html write exported-at.json)."
    : "";
  return { document, findings, summary: summarize(input, file.name, dataTime, findings, note) };
}

/** Drops the internal unusedGrantIds list; the schema has no place for it. */
function toFinding(f: RuleFinding): Finding {
  const out: Finding & { unusedGrantIds?: string[] } = { ...f };
  delete out.unusedGrantIds;
  return out;
}

function summarize(input: Inventory, source: string, dataTime: string, findings: Finding[], note: string): string {
  const grants = input.identities.reduce((n, i) => n + (i.grants?.length ?? 0), 0);
  const names = new Map(input.identities.map((i) => [i.id, i.displayName]));
  const counts = SEVERITIES.map((s) => `${findings.filter((f) => f.severity === s).length} ${s}`).join(", ");
  return [
    `sdt ${VERSION}: ${source}, ${input.identities.length} identities, ${grants} grants, as of ${dataTime}`,
    ...(note ? [note] : []),
    `Findings: ${counts}`,
    ...findings.map((f) => `  ${f.severity.toUpperCase().padEnd(8)}  ${names.get(f.identityId) ?? f.identityId}: ${f.title}`),
  ].join("\n");
}

/** True when any finding is at or above `threshold`, for --fail-on. */
export const failsAt = (findings: Finding[], threshold: Severity) =>
  findings.some((f) => rank(f.severity) >= rank(threshold));
