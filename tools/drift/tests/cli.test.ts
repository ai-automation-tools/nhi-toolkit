import { strict as assert } from "node:assert";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { main } from "../src/main.ts";

const capture = (argv: string[]) => {
  const out: string[] = [];
  const { log, error } = console;
  console.log = (...a: unknown[]) => void out.push(a.join(" "));
  console.error = () => {};
  try {
    return { code: main(argv), out: out.join("\n") };
  } finally {
    Object.assign(console, { log, error });
  }
};

test("reads two inventories, prints a line per finding or --json, and refuses bad input", () => {
  const dir = mkdtempSync(join(tmpdir(), "nhi-drift-"));
  const [a, b] = [join(dir, "a.json"), join(dir, "b.json")];
  const id = (access: string) => ({ id: "aws:role/x", kind: "workload", platform: "aws", displayName: "x", status: "active", grants: [{ id: "p", resource: "r", permission: "p", access }] });
  writeFileSync(a, JSON.stringify({ schemaVersion: "0.2", generatedAt: "2026-11-01T00:00:00Z", producer: { name: "t", version: "0" }, identities: [id("read")] }));
  writeFileSync(b, JSON.stringify({ schemaVersion: "0.2", generatedAt: "2026-11-08T00:00:00Z", producer: { name: "t", version: "0" }, identities: [id("admin")] }));
  const text = capture([a, b]);
  assert.equal(text.code, 0);
  assert.match(text.out, /high\s+aws:role\/x {2}"x" gained admin access: p\n1 finding\(s\)$/);
  assert.equal(JSON.parse(capture([a, b, "--json"]).out).findings.length, 1);
  assert.equal(capture([a]).code, 2);
  assert.equal(capture([a, join(dir, "missing.json")]).code, 2);
  writeFileSync(b, "{}");
  assert.equal(capture([a, b]).code, 2);
});
