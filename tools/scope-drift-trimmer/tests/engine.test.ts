import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { analyze, failsAt } from "../src/engine.ts";
import { EXPORT_ADAPTERS, EXPORT_TIME_FILE, importExports } from "../src/import.ts";
import { inventoryAdapter, InventoryError } from "../src/inventory.ts";
import { awsMapper, entraMapper, NOTES_KEY, oktaMapper, validateInventory, type Mapper } from "@nhi-toolkit/core";
import { VERSION } from "../src/version.ts";
import { fixture } from "./helpers.ts";

// The shared adapter contract: every adapter, on its committed fictional fixtures.
// exported-at.json belongs to no adapter: src/import.ts reads it.
const folder = (dir: string) => readdirSync(new URL(`./fixtures/${dir}/`, import.meta.url)).filter((n) => n !== EXPORT_TIME_FILE).map((n) => `${dir}/${n}`);
const ADAPTERS: [Mapper, string[]][] = [
  [inventoryAdapter, ["estate.inventory.json"]],
  [awsMapper, folder("aws")],
  [entraMapper, folder("entra")],
  [EXPORT_ADAPTERS.find((a) => a.name === "github")!, folder("github")],
  [oktaMapper, folder("okta")],
];

for (const [adapter, files] of ADAPTERS) {
  test(`adapter contract: ${adapter.name}`, () => {
    const input = files.map(fixture);
    const first = adapter.parse(input);
    const doc = { schemaVersion: "0.2", generatedAt: "2026-11-01T00:00:00Z", producer: { name: "t", version: "0" }, identities: first };
    assert.equal(validateInventory(doc), null, "schema-valid output, nothing outside the schema");
    assert.ok(first.length > 0);
    assert.deepEqual(adapter.parse(files.map(fixture)).map((i) => i.id), first.map((i) => i.id), "stable ids");
    for (const i of first) assert.match(i.id, new RegExp(`^${i.platform}:.+`), "ids are <platform>:<native id>");
    for (const f of input) assert.equal(adapter.accepts(JSON.parse(f.content)), true, `${adapter.name} reads ${f.name}`);
  });
}

test("another producer's identities, findings and x keys round-trip unchanged", () => {
  const input = JSON.parse(fixture("estate.inventory.json").content);
  const { document } = analyze(fixture("estate.inventory.json"), { now: new Date("2026-11-05T00:00:00Z") });
  assert.equal(validateInventory(document), null);
  assert.deepEqual(document.identities, input.identities);
  const { "scope-drift-trimmer": mine, ...others } = document.x!;
  assert.deepEqual(others, input.x, "other producers' x keys are unchanged");
  assert.deepEqual(mine, { dataTime: "2026-11-01T00:00:00.000Z" }, "the input's generatedAt is the data's time");
  assert.deepEqual(document.findings!.filter((f) => !f.ruleId.startsWith("scope-drift-trimmer/")), input.findings);
  const added = document.findings!.slice(input.findings.length);
  assert.ok(added.length > 0 && added.every((f) => f.ruleId.startsWith("scope-drift-trimmer/")), "adds only its own findings");
  assert.deepEqual(document.producer, { name: "scope-drift-trimmer", version: VERSION });
  assert.equal(document.generatedAt, "2026-11-05T00:00:00.000Z");
});

test("re-running on its own output a month later keeps the data's time and the findings", () => {
  const first = analyze(fixture("estate.inventory.json"), { now: new Date("2026-11-05T00:00:00Z") });
  const again = analyze({ name: "estate.inventory.json", content: JSON.stringify(first.document) }, { now: new Date("2026-12-05T00:00:00Z") });
  assert.equal(again.document.generatedAt, "2026-12-05T00:00:00.000Z", "generatedAt is the write");
  assert.equal((again.document.x!["scope-drift-trimmer"] as { dataTime: string }).dataTime, "2026-11-01T00:00:00.000Z");
  const shape = (fs: typeof first.findings) => fs.map((f) => [f.id, f.severity, f.title, f.evidence, f.remediation]);
  assert.deepEqual(shape(again.findings), shape(first.findings));
  assert.match(again.summary, /as of 2026-11-01T00:00:00\.000Z/);
});

test("windows never end after the run: a data time later than now is clamped", () => {
  const doc = JSON.parse(fixture("estate.inventory.json").content);
  const { document } = analyze({ name: "future.json", content: JSON.stringify({ ...doc, generatedAt: "2027-01-01T00:00:00Z" }) }, { now: new Date("2026-11-05T00:00:00Z") });
  assert.equal((document.x!["scope-drift-trimmer"] as { dataTime: string }).dataTime, "2026-11-05T00:00:00.000Z");
  const blank = analyze({ name: "blank.json", content: JSON.stringify({ ...doc, x: { "scope-drift-trimmer": { dataTime: "" } } }) }, { now: new Date("2026-11-05T00:00:00Z") });
  assert.equal((blank.document.x!["scope-drift-trimmer"] as { dataTime: string }).dataTime, "2026-11-01T00:00:00.000Z", "an empty one falls back to generatedAt");
  const bad = { name: "bad.json", content: JSON.stringify({ ...doc, x: { "scope-drift-trimmer": { dataTime: "soon" } } }) };
  assert.throws(() => analyze(bad), (e) => e instanceof InventoryError && /bad\.json: unreadable timestamp/.test(e.message));
});

test("re-running on its own output replaces its findings and keeps a reviewer's status", () => {
  const first = analyze(fixture("estate.inventory.json")).document;
  first.findings!.find((f) => f.ruleId === "scope-drift-trimmer/unused-grant")!.status = "accepted-risk";
  const second = analyze({ name: "out.json", content: JSON.stringify(first) }).document;
  assert.equal(second.findings!.length, first.findings!.length);
  assert.deepEqual(second.findings!.map((f) => [f.id, f.status]), first.findings!.map((f) => [f.id, f.status]));
});

test("an empty inventory and an identity with no grants raise nothing", () => {
  for (const name of ["empty.inventory.json", "no-grants.inventory.json"]) {
    const { document, findings } = analyze(fixture(name));
    assert.deepEqual(findings, []);
    assert.equal(validateInventory(document), null);
  }
});

test("malformed JSON, an unknown schema version and an invalid document are refused", () => {
  assert.throws(() => analyze(fixture("malformed.json")), (e) => e instanceof InventoryError && /not valid JSON/.test(e.message));
  assert.throws(() => analyze(fixture("unknown-version.inventory.json")), (e) => e instanceof InventoryError && /unsupported schemaVersion "0.9"/.test(e.message));
  assert.throws(
    () => analyze(fixture("invalid.inventory.json")),
    (e) => e instanceof InventoryError && e.message.includes("/identities/0/grants/0/access") && e.message.includes("#/$defs/grant/properties/access/enum"),
  );
  assert.throws(() => analyze({ name: "bom.json", content: "﻿[]" }), /must be object/);
});

test("--fail-on thresholds", () => {
  const { findings } = analyze(fixture("estate.inventory.json"));
  assert.equal(failsAt(findings, "critical"), true);
  const quiet = analyze(fixture("rules/usage-not-observable.fires.json")).findings;
  assert.equal(failsAt(quiet, "low"), false);
  assert.equal(failsAt(quiet, "info"), true);
});

test("engine, rule and adapter modules import no Node built-ins (ADR-001)", () => {
  const src = new URL("../src/", import.meta.url);
  for (const name of readdirSync(src).filter((n) => n.endsWith(".ts") && n !== "cli.ts" && n !== "io.ts")) {
    const text = readFileSync(new URL(name, src), "utf8");
    assert.ok(!/from\s+["'](node:|fs|path|http|https|net|child_process)["']/.test(text), name);
    assert.ok(!/\b(fetch|XMLHttpRequest)\s*\(/.test(text), name);
  }
});

test("a v0.2 inventory is read, and the output stays v0.2 with its fields", () => {
  const input = JSON.parse(fixture("estate.inventory.json").content);
  const first = { ...input.identities[0], usageLevel: "per-grant", source: { instance: "entra:demo", connector: "entra" } };
  const doc = { ...input, schemaVersion: "0.2", identities: [first, ...input.identities.slice(1)] };
  const { document } = analyze({ name: "v02.json", content: JSON.stringify(doc) }, { now: new Date("2026-11-05T00:00:00Z") });
  assert.equal(document.schemaVersion, "0.2");
  assert.equal(validateInventory(document), null);
  assert.deepEqual(document.identities[0], first);
});

test("a hub export (notes under x.nhi-hub, data time in syncs) gets the same findings as the exports", () => {
  const files = ["okta", "aws"].flatMap((d) => readdirSync(new URL(`./fixtures/${d}/`, import.meta.url)).map((n) => fixture(`${d}/${n}`)));
  const now = new Date("2026-12-10T00:00:00Z");
  const direct = importExports(files, now);
  const { dataTime, ...notes } = JSON.parse(direct.content).x["scope-drift-trimmer"];
  const hub = {
    ...JSON.parse(direct.content),
    schemaVersion: "0.2",
    generatedAt: now.toISOString(),
    syncs: [{ instance: "okta:demo", connector: "okta", startedAt: now.toISOString(), dataTime, complete: true }],
    x: { [NOTES_KEY]: { notes } },
  };
  const ids = (r: ReturnType<typeof analyze>) => r.findings.map((f) => f.id).sort();
  const viaHub = analyze({ name: "hub.json", content: JSON.stringify(hub) }, { now });
  assert.deepEqual(ids(viaHub), ids(analyze(files, { now })));
  assert.ok(viaHub.findings.some((f) => f.ruleId.endsWith("narrower-permission-available")), "AWS recommendations reached the rules");
  assert.equal(viaHub.document.x!["scope-drift-trimmer"] && (viaHub.document.x!["scope-drift-trimmer"] as { dataTime: string }).dataTime, dataTime);
});
