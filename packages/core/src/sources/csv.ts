// CSV import, for any system without an API: one row per identity, or per identity and grant
// (identity columns repeated), with a `csv-map.json` beside it saying which column is which.
//
//   { "csvMap": 1, "platform": "salesforce", "observationDays": 90,
//     "columns": { "id": "Username", "displayName": "Name", "ownerEmail": "Owner", ... } }
//
// Only mapped columns are read, so a password or token column is never touched. Usage is judged
// only when the map names a grant last-used column and says how many days the system's record
// covers (`observationDays`); an empty grant last-used cell then means never used in that window.
import { InventoryError, isoTime, readJson } from "../json.ts";
import type { Mapper } from "../mapper.ts";
import type { Access, Grant, Identity, InputFile, UsageLevel } from "../types.ts";

export const CSV_MAP_FILE = "csv-map.json";

const FIELDS = [
  "id", "displayName", "kind", "status", "ownerName", "ownerEmail", "ownerTeam", "createdAt", "lastUsedAt",
  "resource", "permission", "access", "grantLastUsedAt",
] as const;
type Field = (typeof FIELDS)[number];

export interface CsvMap {
  csvMap: 1;
  /** The `platform` of every identity, and the prefix of its id. Lower-case letters, digits, '-'. */
  platform: string;
  /** Days the system's use record covers; needed to judge grant use. */
  observationDays?: number;
  /** Field name to column header. `id` and `displayName` are required; the rest optional. */
  columns: Partial<Record<Field, string>> & { id: string; displayName: string };
}

const KINDS = new Set(["ai-agent", "service-account", "bot", "ci-job", "mcp-server", "oauth-app", "workload", "privileged-account", "api-key", "workload-identity", "other"]);
const ACCESS = new Set<Access>(["read", "write", "admin", "execute", "other"]);
const STATUS: Record<string, Identity["status"]> = {
  active: "active", enabled: "active", true: "active", yes: "active",
  disabled: "disabled", inactive: "disabled", suspended: "disabled", locked: "disabled", false: "disabled", no: "disabled",
  retired: "retired", deleted: "retired", decommissioned: "retired",
};

/** RFC 4180: commas, double quotes doubled inside quoted fields, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  const endRow = () => {
    row.push(field);
    rows.push(row);
    row = [];
    field = "";
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (s[i + 1] === '"') field += s[++i];
      else quoted = false;
    } else if (c === '"' && field === "") {
      quoted = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      endRow();
    } else {
      field += c;
    }
  }
  if (field !== "" || row.length) endRow();
  return rows.filter((r) => r.some((f) => f.trim() !== ""));
}

const isMap = (doc: unknown): doc is CsvMap =>
  typeof doc === "object" && doc !== null && (doc as { csvMap?: unknown }).csvMap === 1;

function checkMap(map: CsvMap): CsvMap {
  if (typeof map.platform !== "string" || !/^[a-z0-9-]+$/.test(map.platform)) throw new InventoryError(`${CSV_MAP_FILE}: platform must be lower-case letters, digits or '-'`);
  const cols = map.columns as Record<string, unknown> | undefined;
  if (!cols || typeof cols.id !== "string" || typeof cols.displayName !== "string") throw new InventoryError(`${CSV_MAP_FILE}: columns.id and columns.displayName are required`);
  const unknown = Object.keys(cols).filter((k) => !(FIELDS as readonly string[]).includes(k));
  if (unknown.length) throw new InventoryError(`${CSV_MAP_FILE}: unknown column field(s) ${unknown.join(", ")}; known: ${FIELDS.join(", ")}`);
  if (map.observationDays !== undefined && !(Number.isInteger(map.observationDays) && map.observationDays > 0)) throw new InventoryError(`${CSV_MAP_FILE}: observationDays must be a positive whole number`);
  return map;
}

function rowsOf(file: InputFile, map: CsvMap): Record<Field, string | undefined>[] {
  const [header, ...rows] = parseCsv(file.content);
  if (!header) return [];
  const at = new Map(header.map((h, i) => [h.trim(), i]));
  const index = Object.fromEntries(Object.entries(map.columns).map(([field, col]) => {
    if (!at.has(col)) throw new InventoryError(`${file.name}: no column "${col}" (mapped to ${field} in ${CSV_MAP_FILE})`);
    return [field, at.get(col)!];
  }));
  return rows.map((r) => Object.fromEntries(FIELDS.map((f) => [f, index[f] === undefined ? undefined : (r[index[f]] ?? "").trim()])) as Record<Field, string | undefined>);
}

export const csvMapper: Mapper = {
  name: "csv",
  accepts: (doc) => isMap(doc) || (typeof doc === "string" && doc.includes(",")),
  parse(files) {
    const maps = files.filter((f) => f.name.toLowerCase().endsWith(".json")).map(readJson).filter(isMap);
    if (maps.length !== 1) throw new InventoryError(`a csv folder needs exactly one ${CSV_MAP_FILE} (found ${maps.length})`);
    const map = checkMap(maps[0]);
    const c = map.columns;
    const judged = c.grantLastUsedAt !== undefined && map.observationDays !== undefined;
    const level: UsageLevel = judged ? "per-grant" : c.lastUsedAt ? "per-identity" : "none";
    const byId = new Map<string, Identity>();
    for (const file of files.filter((f) => f.name.toLowerCase().endsWith(".csv"))) {
      for (const [n, r] of rowsOf(file, map).entries()) {
        const where = `${file.name} row ${n + 2}`;
        if (!r.id) throw new InventoryError(`${where}: empty ${c.id}`);
        const id = `${map.platform}:${r.id}`;
        let identity = byId.get(id);
        if (!identity) {
          const hasOwner = r.ownerName || r.ownerEmail || r.ownerTeam;
          const ownerMapped = c.ownerName || c.ownerEmail || c.ownerTeam;
          identity = {
            id,
            kind: (r.kind && KINDS.has(r.kind) ? r.kind : "other") as Identity["kind"],
            platform: map.platform as Identity["platform"],
            displayName: r.displayName || r.id,
            status: STATUS[(r.status ?? "").toLowerCase()] ?? "unknown",
            // A mapped but empty owner says there is none; an unmapped one says nobody recorded it.
            ...(hasOwner
              ? { owner: { ...(r.ownerName && { name: r.ownerName }), ...(r.ownerEmail && { email: r.ownerEmail }), ...(r.ownerTeam && { team: r.ownerTeam }) } }
              : ownerMapped ? { owner: null } : {}),
            ...(c.createdAt ? { createdAt: isoTime(r.createdAt, where) } : {}),
            ...(c.lastUsedAt ? { lastUsedAt: isoTime(r.lastUsedAt, where) } : {}),
            usageLevel: level,
            grants: [],
          };
          byId.set(id, identity);
        }
        if (!r.permission) continue;
        const access = r.access?.toLowerCase() as Access | undefined;
        const resource = r.resource || map.platform;
        const grant: Grant = {
          id: `${resource}/${r.permission}`,
          resource,
          permission: r.permission,
          ...(access && ACCESS.has(access) ? { access } : {}),
          ...(judged ? { lastUsedAt: isoTime(r.grantLastUsedAt, where), usageKnown: true, observationDays: map.observationDays } : { usageKnown: false }),
        };
        if (!identity.grants!.some((g) => g.id === grant.id)) identity.grants!.push(grant);
      }
    }
    return [...byId.values()];
  },
};
