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

test("exit 0 clean, 3 with findings, 2 on bad input; --env-map and --json work", () => {
  const dir = mkdtempSync(join(tmpdir(), "nhi-env-isolation-"));
  const file = join(dir, "estate.json");
  const mapFile = join(dir, "env-map.json");
  const base = { schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" } };
  writeFileSync(file, JSON.stringify({ ...base, identities: [] }));
  const clean = capture([file]);
  assert.equal(clean.code, 0);
  assert.match(clean.out, /0 finding\(s\)$/);

  const ci = { id: "t:ci", kind: "service-account", platform: "t", displayName: "ci", status: "active", tags: ["env:dev"], grants: [{ id: "g", resource: "/prod-core", permission: "Owner" }] };
  writeFileSync(file, JSON.stringify({ ...base, identities: [ci] }));
  writeFileSync(mapFile, JSON.stringify({ prod: ["/prod-"] }));
  assert.equal(capture([file]).code, 0, "without a map the resource has no environment");
  const hit = capture([file, "--env-map", mapFile]);
  assert.equal(hit.code, 3);
  assert.match(hit.out, /^high\s+t:ci {2}dev identity "ci" reaches prod$/m);
  assert.equal(JSON.parse(capture([file, "--env-map", mapFile, "--json"]).out).findings.length, 1);

  writeFileSync(mapFile, JSON.stringify({ nope: ["x"] }));
  assert.equal(capture([file, "--env-map", mapFile]).code, 2);
  writeFileSync(file, JSON.stringify({ schemaVersion: "0.2" }));
  assert.equal(capture([file]).code, 2);
  assert.equal(capture([join(dir, "missing.json")]).code, 2);
  assert.equal(capture([]).code, 2);
});
