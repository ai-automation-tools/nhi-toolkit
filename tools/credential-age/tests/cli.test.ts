import { strict as assert } from "node:assert";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { main } from "../src/main.ts";

const capture = (argv: string[]) => {
  const out: string[] = [];
  const err: string[] = [];
  const { log, error } = console;
  console.log = (...a: unknown[]) => void out.push(a.join(" "));
  console.error = (...a: unknown[]) => void err.push(a.join(" "));
  try {
    return { code: main(argv), out: out.join("\n"), err: err.join("\n") };
  } finally {
    Object.assign(console, { log, error });
  }
};

test("reads an inventory file, prints a line per finding or --json, and refuses bad input", () => {
  const dir = mkdtempSync(join(tmpdir(), "nhi-credential-age-"));
  const file = join(dir, "estate.json");
  writeFileSync(file, JSON.stringify({ schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities: [] }));
  const text = capture([file]);
  assert.equal(text.code, 0);
  assert.match(text.out, /0 finding\(s\)$/);
  const json = capture([file, "--json"]);
  assert.deepEqual(JSON.parse(json.out).findings, []);
  writeFileSync(file, JSON.stringify({ schemaVersion: "0.2" }));
  assert.equal(capture([file]).code, 2);
  assert.equal(capture([join(dir, "missing.json")]).code, 2);
  assert.equal(capture([]).code, 2);
});

test("--max-age takes a whole number of days", () => {
  const dir = mkdtempSync(join(tmpdir(), "nhi-credential-age-"));
  const file = join(dir, "estate.json");
  writeFileSync(file, JSON.stringify({ schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities: [] }));
  assert.equal(capture([file, "--max-age", "30"]).code, 0);
  assert.equal(capture([file, "--max-age", "soon"]).code, 2);
});
