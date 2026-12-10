// Reading untrusted JSON and platform timestamps. Browser-safe: no Node built-ins.
import type { InputFile } from "./types.ts";

/** A document a tool refuses to read or write. Nothing is written when one is thrown. */
export class InventoryError extends Error {
  override name = "InventoryError";
}

/** Parses (never evaluates) a JSON file, dropping a BOM. */
export function readJson(file: InputFile): unknown {
  try {
    return JSON.parse(file.content.charCodeAt(0) === 0xfeff ? file.content.slice(1) : file.content);
  } catch (e) {
    throw new InventoryError(`${file.name}: not valid JSON (${(e as Error).message})`);
  }
}

/**
 * A platform timestamp as ISO 8601 UTC, or null when absent. Graph's own examples write
 * offsets like "-8:00", so a one-digit offset hour is padded first.
 */
export function isoTime(v: unknown, file: string): string | null {
  if (v === null || v === undefined || v === "") return null;
  const ms = Date.parse(String(v).replace(/([+-])(\d:\d\d)$/, "$10$2"));
  if (typeof v !== "string" || Number.isNaN(ms)) throw new InventoryError(`${file}: unreadable timestamp ${JSON.stringify(v)}`);
  return new Date(ms).toISOString();
}

/**
 * The file the Entra ID and Okta export scripts write, `{"exportedAt": "<ISO time>"}`, because
 * neither platform's responses record when they were taken.
 */
export const EXPORT_TIME_FILE = "exported-at.json";

/** The time an `exported-at.json` document records, or null when `doc` isn't one. */
export const exportedAt = (doc: unknown): string | null => {
  const v = typeof doc === "object" && doc !== null && !Array.isArray(doc) ? (doc as { exportedAt?: unknown }).exportedAt : undefined;
  return typeof v === "string" && v !== "" ? v : null;
};
