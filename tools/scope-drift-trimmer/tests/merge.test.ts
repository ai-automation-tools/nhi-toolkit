import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { analyze } from "../src/engine.ts";
import { InventoryError } from "../src/inventory.ts";
import { mergeInventories } from "../src/merge.ts";
import { REVIEW_COLUMNS, reviewCsv } from "../src/review.ts";
import { parseCsv, validateInventory, type Grant, type Identity, type InputFile, type Inventory } from "@nhi-toolkit/core";
import { fixture } from "./helpers.ts";

const NOW = new Date("2026-12-01T00:00:00Z");
const THREE = ["estate.inventory.json", "merge/ghost-grant.inventory.json", "merge/mcp-frisk.inventory.json"];
const merge = (...files: InputFile[]) => analyze(mergeInventories(files).file, { now: NOW });
const folder = (dir: string) => readdirSync(new URL(`./fixtures/${dir}/`, import.meta.url)).map((n) => fixture(`${dir}/${n}`));

const ID = "azure-entra:sp/00000000-0000-4000-8000-000000000001";
const doc = (name: string, generatedAt: string, identity: Partial<Identity> = {}, rest: Partial<Inventory> = {}): InputFile => ({
  name,
  content: JSON.stringify({
    schemaVersion: "0.1", generatedAt, producer: { name: "t", version: "0" },
    identities: [{ id: ID, kind: "oauth-app", platform: "azure-entra", displayName: "app", status: "active", ...identity }],
    ...rest,
  }),
});
const grant = (g: Partial<Grant> = {}): Grant => ({ id: "g1", resource: "graph:Mail.Send", permission: "Mail.Send", access: "write", ...g });

test("GhostGrant, MCPFrisk and sdt documents combine by identity id", () => {
  const files = THREE.map(fixture);
  const { file, note } = mergeInventories(files);
  assert.deepEqual(note.split(String.fromCharCode(10)), ["Merged 3 inventories: 10 identities, 1 in more than one.", "Kept only the newest copy of x data that differs: ghost-grant."]);
  const { document, findings } = analyze(file, { now: NOW });
  assert.equal(validateInventory(document), null);

  const app = document.identities.find((i) => i.id === "github:app/314159")!;
  assert.equal(app.status, "retired", "the newest document's status");
  assert.equal(app.kind, "bot", "a kind a tool could tell beats a newer \"other\"");
  assert.deepEqual(app.owner, { team: "developer-experience", email: "dx@example.com" }, "kept from the document that has it");
  assert.equal(app.grants!.length, 2);
  assert.equal(app.credentials!.length, 2);

  const inputs = files.map((f) => JSON.parse(f.content) as Inventory);
  const ids = new Set(document.findings!.map((f) => f.id));
  for (const f of inputs.flatMap((d) => d.findings ?? [])) assert.ok(ids.has(f.id), f.id);
  for (const [k, v] of inputs.flatMap((d) => Object.entries(d.x ?? {})).filter(([k]) => k === "checked" || k === "files")) assert.deepEqual(document.x![k], v);

  // The estate is the only document that records use, so the older MCPFrisk one moves no window.
  assert.match(document.x!["scope-drift-trimmer"] ? JSON.stringify(document.x!["scope-drift-trimmer"]) : "", /"dataTime":"2026-11-01T00:00:00\.000Z"/);
  const alone = analyze(fixture(THREE[0]), { now: NOW }).findings;
  assert.deepEqual(findings.map((f) => [f.id, f.severity]).sort(), alone.map((f) => [f.id, f.severity]).sort());
  assert.match(findings[0].evidence!, /^Source: estate\.inventory\.json/);
});

test("the order the files are named in changes nothing but ties", () => {
  const shape = (files: InputFile[]) => {
    const { document } = merge(...files);
    return [document.identities.toSorted((a, b) => (a.id < b.id ? -1 : 1)), document.findings!.map((f) => f.id).sort()];
  };
  assert.deepEqual(shape(THREE.map(fixture)), shape(THREE.toReversed().map(fixture)));
});

test("a grant one document can't judge is never called unused because another could", () => {
  const unused = doc("old.json", "2026-10-01T00:00:00Z", { lastUsedAt: null, grants: [grant({ usageKnown: true, observationDays: 90, lastUsedAt: null })] });
  const signedIn = doc("new.json", "2026-11-01T00:00:00Z", { lastUsedAt: "2026-10-20T00:00:00Z", grants: [grant({ usageKnown: false, observationDays: 90 })] });
  assert.equal(analyze(unused, { now: NOW }).findings[0].unusedGrantIds.length, 1, "on its own, it is");
  for (const files of [[unused, signedIn], [signedIn, unused]]) {
    const { document, findings } = merge(...files);
    assert.equal(document.identities[0].grants![0].usageKnown, false);
    assert.equal(document.identities[0].lastUsedAt, "2026-10-20T00:00:00Z");
    assert.deepEqual(findings.map((f) => f.ruleId), ["scope-drift-trimmer/usage-not-observable"]);
    assert.deepEqual(findings.flatMap((f) => f.unusedGrantIds), []);
  }
});

test("windows end at the earliest usage data, and the latest use on record counts", () => {
  const a = doc("a.json", "2026-10-01T00:00:00Z", { lastUsedAt: null, grants: [grant({ usageKnown: true, observationDays: 30, lastUsedAt: null })] });
  const b = doc("b.json", "2026-11-01T00:00:00Z", { grants: [grant({ usageKnown: true, observationDays: 90, lastUsedAt: "2026-10-15T00:00:00Z" })] });
  const { document, findings } = merge(a, b);
  assert.equal((document.x!["scope-drift-trimmer"] as { dataTime: string }).dataTime, "2026-10-01T00:00:00.000Z");
  assert.deepEqual(document.identities[0].grants, [grant({ usageKnown: true, observationDays: 90, lastUsedAt: "2026-10-15T00:00:00Z" })]);
  assert.deepEqual(findings, []);
});

test("grants that only share an id both stay, and a document that says nothing about use changes nothing", () => {
  const a = doc("a.json", "2026-10-01T00:00:00Z", { grants: [grant({ usageKnown: true, observationDays: 90, lastUsedAt: null })] });
  const b = doc("b.json", "2026-11-01T00:00:00Z", { grants: [grant(), grant({ resource: "graph:other" })] });
  const { document } = merge(a, b);
  assert.deepEqual(document.identities[0].grants, [grant({ usageKnown: true, observationDays: 90, lastUsedAt: null }), grant({ resource: "graph:other" })]);
});

test("imported documents keep their source files, drafts and findings through a merge", () => {
  const okta = analyze(folder("okta"), { now: NOW });
  const aws = analyze(folder("aws"), { now: NOW });
  const both = merge(...[okta, aws].map((r, i) => ({ name: `${i}.json`, content: JSON.stringify(r.document) })));
  const shape = (fs: typeof both.findings) => fs.map((f) => [f.id, f.severity, f.remediation, f.evidence!.split(". ")[0]]).sort();
  assert.deepEqual(shape(both.findings), shape([...okta.findings, ...aws.findings]));
});

test("a reviewer's verdict in any document survives, and differing x data is reported", () => {
  const first = analyze(fixture(THREE[0]), { now: NOW }).document;
  const reviewed = structuredClone(first);
  const id = reviewed.findings!.find((f) => f.ruleId === "scope-drift-trimmer/unused-grant")!.id;
  reviewed.findings!.find((f) => f.id === id)!.status = "accepted-risk";
  reviewed.x!["ghost-grant"] = { scanId: "scan-0002" };
  const files = [first, reviewed].map((d, i) => ({ name: `${i}.json`, content: JSON.stringify(d) }));
  const { file, note } = mergeInventories(files);
  assert.match(note, /Kept only the newest copy of x data that differs: ghost-grant\./);
  assert.equal(analyze(file, { now: NOW }).document.findings!.find((f) => f.id === id)!.status, "accepted-risk");
});

test("one v0.2 document makes the merge v0.2", () => {
  const v02 = doc("v02.json", "2026-11-01T00:00:00Z", { usageLevel: "none", tags: ["env:prod"] }, { schemaVersion: "0.2" });
  const { document } = merge(v02, doc("v01.json", "2026-11-02T00:00:00Z", { tags: ["team:a"] }));
  assert.equal(document.schemaVersion, "0.2");
  assert.equal(document.identities[0].usageLevel, "none");
  assert.deepEqual(document.identities[0].tags, ["team:a", "env:prod"]);
});

test("merge refuses one file, an export and an invalid inventory", () => {
  const refuses = (files: InputFile[], message: RegExp) => assert.throws(() => mergeInventories(files), (e) => e instanceof InventoryError && message.test(e.message));
  refuses([fixture(THREE[0])], /two or more/);
  refuses([fixture(THREE[0]), fixture("okta/clients.json")], /clients\.json: not an inventory; run sdt analyze/);
  refuses([fixture(THREE[0]), fixture("invalid.inventory.json")], /invalid\.inventory\.json: \/identities\/0/);
  refuses([fixture(THREE[0]), fixture("malformed.json")], /not valid JSON/);
  assert.equal(merge(fixture("empty.inventory.json"), fixture("empty.inventory.json")).document.identities.length, 0);
});

test("the review CSV has a row per grant, and never calls an unobservable one unused", () => {
  const result = merge(...THREE.map(fixture));
  const csv = reviewCsv(result);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  const [header, ...rows] = parseCsv(csv);
  assert.deepEqual(header, [...REVIEW_COLUMNS]);
  assert.ok(rows.every((r) => r.length === header.length));
  assert.equal(rows.length, result.document.identities.reduce((n, i) => n + Math.max(1, i.grants?.length ?? 0), 0));
  const at = (identity: string, permission: string) => {
    const row = rows.find((r) => r[0] === identity && r[8] === permission)!;
    return Object.fromEntries(header.map((h, i) => [h, row[i]]));
  };
  for (const i of result.document.identities) for (const g of i.grants ?? []) if (!g.usageKnown) assert.equal(at(i.displayName, g.permission).Use, "not judged");

  const mail = at("legacy-invoice-sync", "Mail.Send");
  assert.equal(mail.Owner, "none recorded");
  assert.equal(mail.Use, "not used");
  assert.equal(mail["Use basis"], "90 days, 2026-08-03 to 2026-11-01");
  assert.equal(mail["Grant findings"], "critical scope-drift-trimmer/dormant-privileged-identity");
  assert.equal(mail["Identity findings"], "low ghost-grant/credential-expiring (accepted-risk)");
  assert.equal(mail.Decision, "");
  assert.equal(at("legacy-invoice-sync", "User.Read.All")["Grant findings"], "");
  assert.equal(at("log-shipper-lambda", "iam:PassRole")["Use basis"], "IAM records no use of iam:PassRole");
  assert.equal(at("ci-deploy", "s3:*").Use, "not judged");
  assert.equal(at("user-sync-service", "okta.groups.read").Use, "used");
  assert.equal(at("standup-bot", "").Owner, "not in the source data");
  assert.match(at("files", "")["Identity findings"], /medium unpinned-package/);
});

test("the review CSV defuses spreadsheet formulas and quotes its cells", () => {
  const csv = reviewCsv(merge(...THREE.map(fixture)));
  assert.ok(csv.includes(`"'=HYPERLINK(""https://example.com"",""release-notes-agent"")"`));
  const hostile = doc("h.json", "2026-11-01T00:00:00Z", { displayName: "a\nb", grants: [grant({ permission: "@SUM(1)" }), grant({ permission: "-1" }), grant({ permission: "\t+1" })] });
  const rows = parseCsv(reviewCsv(analyze(hostile, { now: NOW }))).slice(1);
  assert.deepEqual(rows.map((r) => [r[0], r[8]]), [["a b", "'@SUM(1)"], ["a b", "'-1"], ["a b", "' +1"]]);
});
