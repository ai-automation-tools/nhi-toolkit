import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { csvMapper, InventoryError, parseCsv, validateInventory, type InputFile } from "../src/index.ts";

// Fictional accounts from a made-up `legacy-erp` system. The planted problem: svc-invoice-export
// has no owner, holds an admin right it never used and last logged in on 2026-05-20. The
// Password column is never mapped, so it is never read.
const DIR = new URL("./fixtures/csv/", import.meta.url);
const files = (): InputFile[] => readdirSync(DIR).map((name) => ({ name, content: readFileSync(new URL(name, DIR), "utf8") }));
const AS_OF = new Date("2026-11-05T00:00:00Z");

test("parseCsv reads quoted fields, doubled quotes, CRLF and a BOM, and drops blank lines", () => {
  assert.deepEqual(parseCsv('\uFEFFa,b\r\n"x, y","say ""hi"""\r\n\r\n,last\n'), [["a", "b"], ["x, y", 'say "hi"'], ["", "last"]]);
  assert.deepEqual(parseCsv('a\n"multi\nline"'), [["a"], ["multi\nline"]]);
});

test("one identity per account, grants from its rows, owner and use from the mapped columns", () => {
  const ids = csvMapper.parse(files(), AS_OF);
  const doc = { schemaVersion: "0.2", generatedAt: AS_OF.toISOString(), producer: { name: "t", version: "0" }, identities: ids };
  assert.equal(validateInventory(doc), null);
  assert.deepEqual(ids.map((i) => i.id), ["legacy-erp:svc-invoice-export", "legacy-erp:svc-report-reader", "legacy-erp:bot-ticket-sync", "legacy-erp:svc-old-backup"]);

  const [invoice, reader, bot, old] = ids;
  assert.equal(invoice.owner, null, "a mapped but empty owner is none on record");
  assert.deepEqual(invoice.grants, [{
    id: "erp:finance/invoice.export", resource: "erp:finance", permission: "invoice.export", access: "admin",
    lastUsedAt: null, usageKnown: true, observationDays: 90,
  }]);
  assert.equal(invoice.lastUsedAt, "2026-05-20T00:00:00.000Z");
  assert.equal(invoice.usageLevel, "per-grant");
  assert.equal(reader.displayName, "Reports reader, nightly");
  assert.deepEqual(reader.owner, { team: "Finance Ops", email: "finance-ops@example.com" });
  assert.equal(bot.displayName, 'Ticket "sync" bot');
  assert.deepEqual(bot.grants!.map((g) => [g.permission, g.lastUsedAt]), [["tickets.update", "2026-10-30T00:00:00.000Z"], ["tickets.admin", null]]);
  assert.deepEqual([old.status, old.grants], ["disabled", []]);
  assert.doesNotMatch(JSON.stringify(ids), /not exported/, "the unmapped Password column is never read");
});

test("without observationDays, grant use is not judged", () => {
  const unjudged = files().map((f) => f.name === "csv-map.json" ? { ...f, content: f.content.replace('"observationDays": 90,', "") } : f);
  const ids = csvMapper.parse(unjudged, AS_OF);
  assert.ok(ids.flatMap((i) => i.grants!).every((g) => g.usageKnown === false && g.lastUsedAt === undefined));
  assert.equal(ids[0].usageLevel, "per-identity");
});

test("a missing or bad map, a missing column and an empty id are refused", () => {
  const csv = files().filter((f) => f.name.endsWith(".csv"));
  const withMap = (map: object) => [...csv, { name: "csv-map.json", content: JSON.stringify(map) }];
  const map = JSON.parse(readFileSync(new URL("csv-map.json", DIR), "utf8"));
  const refuses = (input: InputFile[], message: RegExp) => assert.throws(() => csvMapper.parse(input, AS_OF), (e) => e instanceof InventoryError && message.test(e.message));
  refuses(csv, /exactly one csv-map\.json \(found 0\)/);
  refuses(withMap({ ...map, platform: "Legacy ERP" }), /platform must be lower-case/);
  refuses(withMap({ ...map, columns: { ...map.columns, password: "Password" } }), /unknown column field\(s\) password/);
  refuses(withMap({ ...map, columns: { ...map.columns, id: "User" } }), /no column "User" \(mapped to id/);
  refuses(withMap({ ...map, observationDays: 0 }), /observationDays must be a positive whole number/);
  refuses([{ name: "a.csv", content: "Account,Name\n,nobody\n" }, { name: "csv-map.json", content: JSON.stringify({ csvMap: 1, platform: "x", columns: { id: "Account", displayName: "Name" } }) }], /a\.csv row 2: empty Account/);
});
