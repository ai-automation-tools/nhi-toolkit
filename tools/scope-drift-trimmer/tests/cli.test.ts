import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { validateInventory } from "@nhi-toolkit/core";
import { fixturePath } from "./helpers.ts";

const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const blocker = new URL("./fixtures/block-network.mjs", import.meta.url).href;
const dir = mkdtempSync(join(tmpdir(), "sdt-cli-"));

const sdt = (...args: string[]) => spawnSync(process.execPath, ["--import", blocker, cli, ...args], { encoding: "utf8" });

test("the network blocker really blocks", () => {
  const r = spawnSync(process.execPath, ["--import", blocker, "-e", "require('node:net').connect(443, 'example.com')"], { encoding: "utf8" });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /network blocked by test/);
});

test("sdt analyze writes a schema-valid inventory and a summary, with outbound sockets blocked", () => {
  const out = join(dir, "out.json");
  const r = sdt("analyze", fileURLToPath(fixturePath("estate.inventory.json")), "--out", out);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Findings: 1 critical, 3 high, 2 medium, 0 low, 4 info/);
  assert.match(r.stdout, /CRITICAL {2}legacy-invoice-sync: Dormant privileged identity with no owner/);
  assert.equal(validateInventory(JSON.parse(readFileSync(out, "utf8"))), null);
});

test("sdt analyze reads export files and folders, with outbound sockets blocked", () => {
  const out = join(dir, "imported.json");
  const r = sdt("analyze", fileURLToPath(fixturePath("entra/")), fileURLToPath(fixturePath("aws/findings.json")), fileURLToPath(fixturePath("aws/analyzer.json")), "--out", out);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /CRITICAL {2}legacy-invoice-sync: Dormant privileged identity with no owner/);
  assert.match(r.stdout, /HIGH {6}reports-reader: Unused grant/);
  assert.equal(validateInventory(JSON.parse(readFileSync(out, "utf8"))), null);
  assert.equal(sdt("analyze", fileURLToPath(fixturePath("aws/findings.json"))).status, 2, "findings without the analyzer");
});

test("sdt merge writes one inventory and the review CSV, with outbound sockets blocked", () => {
  const out = join(dir, "merged.json");
  const csv = join(dir, "review.csv");
  const inputs = ["estate.inventory.json", "merge/"].map((n) => fileURLToPath(fixturePath(n)));
  const r = sdt("merge", ...inputs, "--out", out, "--csv", csv, "--fail-on", "critical");
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^Merged 3 inventories: 10 identities, 1 in more than one\.\n/);
  assert.equal(validateInventory(JSON.parse(readFileSync(out, "utf8"))), null);
  assert.match(readFileSync(csv, "utf8"), /legacy-invoice-sync,azure-entra:sp/);
  assert.equal(sdt("merge", inputs[0], "--csv", join(dir, "none.csv")).status, 2, "one file");
  assert.equal(existsSync(join(dir, "none.csv")), false);
  assert.equal(sdt("combine", ...inputs).status, 2);
});

test("--fail-on sets the exit code", () => {
  const input = fileURLToPath(fixturePath("estate.inventory.json"));
  assert.equal(sdt("analyze", input, "--fail-on", "critical").status, 1);
  assert.equal(sdt("analyze", fileURLToPath(fixturePath("empty.inventory.json")), "--fail-on", "info").status, 0);
  assert.equal(sdt("analyze", input, "--fail-on", "severe").status, 2);
});

test("an invalid document exits non-zero with the schema path and writes nothing", () => {
  const out = join(dir, "never.json");
  const r = sdt("analyze", fileURLToPath(fixturePath("invalid.inventory.json")), "--out", out);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /\/identities\/0\/grants\/0\/access .*#\/\$defs\/grant\/properties\/access\/enum/);
  assert.equal(existsSync(out), false);
});

test("bad usage and a missing file exit 2", () => {
  assert.equal(sdt().status, 2);
  assert.equal(sdt("analyze", join(dir, "missing.json")).status, 2);
  assert.match(sdt("--version").stdout, /^sdt \d+\.\d+\.\d+/);
});
