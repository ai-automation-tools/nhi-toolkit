import { strict as assert } from "node:assert";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { validateInventory, type Identity, type Inventory } from "@nhi-toolkit/core";
import { analyze } from "@nhi-toolkit/scope-drift-trimmer/engine";
import { main } from "../src/main.ts";
import { readSnapshot, snapshots } from "../src/store.ts";
import { KEEP, writeSnapshot } from "../src/write.ts";

// The mappers' fictional export fixtures, shared with Scope Drift Trimmer's tests.
const FIXTURES = fileURLToPath(new URL("../../../tools/scope-drift-trimmer/tests/fixtures/", import.meta.url));
const NOW = new Date("2026-12-10T00:00:00Z");

function sandbox() {
  const dir = mkdtempSync(join(tmpdir(), "nhi-hub-"));
  const env = { NHI_HOME: join(dir, "home") };
  const run = (args: string[], now = NOW) => {
    const out: string[] = [];
    const err: string[] = [];
    const log = console.log, error = console.error, write = process.stdout.write;
    console.log = (...a: unknown[]) => void out.push(a.join(" "));
    console.error = (...a: unknown[]) => void err.push(a.join(" "));
    process.stdout.write = ((s: string) => (out.push(s), true)) as typeof process.stdout.write;
    try {
      const code = main(args, now, env);
      return { code, out: out.join("\n"), err: err.join("\n") };
    } finally {
      Object.assign(console, { log, error });
      process.stdout.write = write;
    }
  };
  return { dir, home: env.NHI_HOME, run, fixture: (name: string) => join(FIXTURES, name) };
}

test("sync stores a schema-valid v0.2 snapshot with its source, usage grade and sync record", () => {
  const s = sandbox();
  const r = s.run(["sync", "entra:demo", "--from", s.fixture("entra")]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^entra:demo: \d+ identities, \d+ grants, \d+ credentials/);
  const [name] = snapshots(s.home, "entra:demo");
  assert.equal(name, "2026-12-10T00-00-00-000Z");
  const doc = JSON.parse(readFileSync(join(s.home, "snapshots", "entra", "demo", `${name}.json`), "utf8")) as Inventory;
  assert.equal(validateInventory(doc), null);
  assert.equal(doc.schemaVersion, "0.2");
  assert.deepEqual(doc.syncs!.map((x) => [x.instance, x.mode, x.complete, x.dataTime]), [["entra:demo", "file", true, "2026-11-05T00:00:00.000Z"]]);
  for (const i of doc.identities) {
    assert.equal(i.source?.instance, "entra:demo");
    assert.equal(i.usageLevel, "per-identity");
  }
  if (process.platform !== "win32") {
    assert.equal(statSync(join(s.home, "snapshots", "entra", "demo")).mode & 0o777, 0o700);
    assert.equal(statSync(join(s.home, "snapshots", "entra", "demo", `${name}.json`)).mode & 0o777, 0o600);
  }
});

test("list, show and export read the newest snapshot of every instance", () => {
  const s = sandbox();
  assert.equal(s.run(["sync", "entra:demo", "--from", s.fixture("entra")]).code, 0);
  assert.equal(s.run(["sync", "aws:demo", "--from", s.fixture("aws")]).code, 0);
  const list = s.run(["list", "--json"]);
  assert.equal(list.code, 0, list.err);
  const ids = JSON.parse(list.out) as Identity[];
  assert.deepEqual([...new Set(ids.map((i) => i.source?.instance))].sort(), ["aws:demo", "entra:demo"]);

  const one = ids[0];
  const shown = s.run(["show", one.id]);
  assert.equal(shown.code, 0);
  assert.deepEqual(JSON.parse(shown.out), one);
  assert.equal(s.run(["show", "nope:1"]).code, 1);

  const out = join(s.dir, "all.json");
  assert.equal(s.run(["export", "--out", out]).code, 0);
  const all = JSON.parse(readFileSync(out, "utf8")) as Inventory;
  assert.equal(validateInventory(all), null);
  assert.equal(all.identities.length, ids.length);
  assert.equal(all.syncs!.length, 2);
});

test("list filters, and exits 1 when nothing matches", () => {
  const s = sandbox();
  s.run(["sync", "aws:demo", "--from", s.fixture("aws")]);
  const ids = JSON.parse(s.run(["list", "--json"]).out) as Identity[];
  const platform = s.run(["list", "--platform", "aws", "--json"]);
  assert.equal(JSON.parse(platform.out).length, ids.length);
  assert.equal(s.run(["list", "--platform", "okta"]).code, 1);
  const orphans = JSON.parse(s.run(["list", "--orphans", "--json"]).out || "[]") as Identity[];
  assert.ok(orphans.every((i) => !i.owner));
  assert.equal(s.run(["list", "--owner", "maybe"]).code, 2);
  const text = s.run(["list"]);
  assert.equal(text.out.split("\n").length, ids.length);
  assert.ok(text.out.split("\n").every((line) => / {2}aws:demo$/.test(line)));
});

test("the newest snapshot wins, and only the last KEEP are kept", () => {
  const s = sandbox();
  for (let d = 0; d < KEEP + 2; d++) {
    assert.equal(s.run(["sync", "aws:demo", "--from", s.fixture("aws")], new Date(Date.UTC(2026, 11, 1, 0, 0, d))).code, 0);
  }
  const names = snapshots(s.home, "aws:demo");
  assert.equal(names.length, KEEP);
  assert.equal(names.at(-1), "2026-12-01T00-00-31-000Z");
  assert.equal(names[0], "2026-12-01T00-00-02-000Z");
});

test("sync refuses a bad instance, an unknown connector, a foreign page and a secret, writing nothing", () => {
  const s = sandbox();
  assert.match(s.run(["sync", "entra", "--from", s.fixture("entra")]).err, /instance must be <connector>:<name>/);
  assert.match(s.run(["sync", "../x:y", "--from", s.fixture("entra")]).err, /instance must be/);
  assert.match(s.run(["sync", "teams:demo", "--from", s.fixture("entra")]).err, /no connector "teams"; the hub has: aws, entra, gcp, github, google-workspace, kubernetes, okta, one-identity-manager, salesforce, slack/);
  assert.match(s.run(["sync", "aws:demo", "--from", s.fixture("entra")]).err, /not a aws page this hub reads/);

  const dir = join(s.dir, "leaky");
  cpSync(s.fixture("entra"), dir, { recursive: true });
  const sp = join(dir, "service-principals.json");
  const token = `ghp_${"FAKE".repeat(9)}`;
  writeFileSync(sp, readFileSync(sp, "utf8").replace(/"displayName": "([^"]*)"/g, `"displayName": "${token}"`));
  const r = s.run(["sync", "entra:demo", "--from", dir]);
  assert.equal(r.code, 2);
  assert.match(r.err, /looks like a raw secret; nothing was written/);
  assert.doesNotMatch(r.err, /ghp_/);
  assert.deepEqual(snapshots(s.home, "entra:demo"), []);
  assert.throws(() => readdirSync(join(s.home, "snapshots", "slack")));
});

test("list with no snapshots exits 1, and usage errors exit 2", () => {
  const s = sandbox();
  assert.equal(s.run(["list"]).code, 1);
  assert.equal(s.run([]).code, 2);
  assert.equal(s.run(["frob"]).code, 2);
  assert.equal(s.run(["--version"]).code, 0);
});

test("tests run with outbound connections blocked", async () => {
  await assert.rejects(async () => fetch("https://example.com"), /network blocked by test/);
});

test("diff compares the last two snapshots, or the ones named, and needs two", () => {
  const s = sandbox();
  assert.match(s.run(["diff", "aws:demo"]).err, /diff needs two snapshots of aws:demo; it has 0/);
  s.run(["sync", "aws:demo", "--from", s.fixture("aws")], new Date("2026-12-01T00:00:00Z"));
  s.run(["sync", "aws:demo", "--from", s.fixture("aws")], new Date("2026-12-02T00:00:00Z"));
  const r = s.run(["diff", "aws:demo"]);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, "aws:demo: 2026-12-01T00-00-00-000Z -> 2026-12-02T00-00-00-000Z");
  const j = JSON.parse(s.run(["diff", "aws:demo", "2026-12-01T00-00-00-000Z", "2026-12-02T00-00-00-000Z", "--json"]).out);
  assert.deepEqual([j.identities.added, j.partial], [[], false]);
  assert.match(s.run(["diff", "aws:demo", "nope"]).err, /no snapshot nope for aws:demo/);
});

test("a csv source syncs through its map, and the planted problem reaches the analyzer", () => {
  const s = sandbox();
  const csv = fileURLToPath(new URL("../../core/tests/fixtures/csv/", import.meta.url));
  const r = s.run(["sync", "csv:erp", "--from", csv]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^csv:erp: 4 identities, 4 grants, 0 credentials/);
  const out = join(s.dir, "erp.json");
  s.run(["export", "--out", out]);
  const { findings } = analyze({ name: "erp.json", content: readFileSync(out, "utf8") }, { now: NOW });
  const critical = findings.filter((f) => f.severity === "critical");
  assert.deepEqual(critical.map((f) => [f.identityId, f.ruleId]), [["legacy-erp:svc-invoice-export", "scope-drift-trimmer/dormant-privileged-identity"]]);
  assert.ok(findings.some((f) => f.identityId === "legacy-erp:bot-ticket-sync" && f.severity === "high"));
  assert.deepEqual(JSON.parse(s.run(["list", "--orphans", "--json"]).out).map((i: Identity) => i.id), ["legacy-erp:svc-invoice-export"]);
});

test("a scim source syncs, finds the ownerless bot, and a missing page makes a partial sync that reports no removals", () => {
  const s = sandbox();
  const scim = fileURLToPath(new URL("../../core/tests/fixtures/scim/", import.meta.url));
  const r = s.run(["sync", "scim:iiq", "--from", scim], new Date("2026-12-01T00:00:00Z"));
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^scim:iiq: 3 identities, 3 grants, 0 credentials/);
  assert.deepEqual(JSON.parse(s.run(["list", "--owner", "none", "--json"]).out).map((i: Identity) => i.id), ["identityiq:8a00f3"]);

  const partial = join(s.dir, "partial");
  cpSync(scim, partial, { recursive: true });
  rmSync(join(partial, "users-2.json"));
  const p = s.run(["sync", "scim:iiq", "--from", partial], new Date("2026-12-02T00:00:00Z"));
  assert.match(p.out, /Partial: users: 3 of 5 read \(a page is missing\)/);
  const d = JSON.parse(s.run(["diff", "scim:iiq", "--json"]).out);
  assert.deepEqual([d.partial, d.identities.removed], [true, []]);
});

test("diff --drift reports only access that grew, and exits 3 when there is some", () => {
  const s = sandbox();
  s.run(["sync", "aws:demo", "--from", s.fixture("aws")], new Date("2026-12-01T00:00:00Z"));
  s.run(["sync", "aws:demo", "--from", s.fixture("aws")], new Date("2026-12-02T00:00:00Z"));
  const same = s.run(["diff", "aws:demo", "--drift"]);
  assert.deepEqual([same.code, same.out.split("\n").at(-1)], [0, "0 drift finding(s)"]);
  const doc = readSnapshot(s.home, "aws:demo");
  const i = doc.identities.find((x) => x.status === "active")!;
  i.grants = [...(i.grants ?? []), { id: "policy/AdministratorAccess", resource: "arn:aws:iam::aws:policy/AdministratorAccess", permission: "AdministratorAccess", access: "admin" }];
  writeSnapshot(s.home, "aws:demo", { ...doc, generatedAt: "2026-12-03T00:00:00.000Z" });
  const grew = s.run(["diff", "aws:demo", "--drift", "--json"]);
  assert.equal(grew.code, 3, grew.err);
  assert.deepEqual(JSON.parse(grew.out).findings.map((f: { ruleId: string }) => f.ruleId), ["drift/admin-grant"]);
});
