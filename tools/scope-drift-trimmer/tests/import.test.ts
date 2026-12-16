import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { analyze } from "../src/engine.ts";
import { InventoryError } from "../src/inventory.ts";
import { validateInventory } from "@nhi-toolkit/core";
import type { Grant, InputFile } from "@nhi-toolkit/core";
import { fixture, fixturePath } from "./helpers.ts";

const NOW = new Date("2026-11-05T00:00:00Z");
const folder = (dir: string) => readdirSync(fixturePath(`${dir}/`)).sort().map((n) => fixture(`${dir}/${n}`));
const run = (files: InputFile[]) => analyze(files, { now: NOW });
const aws = run(folder("aws"));
const entra = run(folder("entra"));
const identity = (r: typeof aws, name: string) => r.document.identities.find((i) => i.displayName === name)!;
const grant = (r: typeof aws, name: string, permission: string) => identity(r, name).grants!.find((g) => g.permission === permission)!;
const findingsOf = (r: typeof aws, name: string) => r.findings.filter((f) => f.identityId === identity(r, name).id);

test("imports produce a schema-valid inventory with this tool's x data", () => {
  for (const r of [aws, entra]) {
    assert.equal(validateInventory(r.document), null);
    assert.ok(r.findings.length > 0);
  }
  assert.deepEqual(Object.keys(aws.document.x!), ["scope-drift-trimmer"]);
});

test("AWS: unused actions are usageKnown true over the analyzer's window", () => {
  for (const p of ["iam:CreateUser", "iam:AttachRolePolicy"]) {
    const g = grant(aws, "ci-deploy", p);
    assert.equal(g.usageKnown, true, p);
    assert.equal(g.observationDays, 90, p);
  }
  assert.equal(grant(aws, "ci-deploy", "iam:CreateUser").lastUsedAt, null);
  assert.equal(grant(aws, "ci-deploy", "iam:AttachRolePolicy").lastUsedAt, "2026-05-01T10:00:00.000Z");

  const files = folder("aws").map((f) => (f.name === "analyzer.json" ? { ...f, content: f.content.replace('"unusedAccessAge": 90', '"unusedAccessAge": 30') } : f));
  const short = run(files);
  assert.ok(short.document.identities.flatMap((i) => i.grants!).filter((g) => g.usageKnown).every((g) => g.observationDays === 30));
});

test("AWS: iam:PassRole and data-plane actions are usageKnown false and only in usage-not-observable", () => {
  const passRole = grant(aws, "ci-deploy", "iam:PassRole");
  const putObject = grant(aws, "reports-reader", "s3:PutObject");
  for (const g of [passRole, putObject]) assert.equal(g.usageKnown, false, g.permission);
  for (const f of aws.findings) {
    const mentions = f.evidence!.includes("iam:PassRole") || f.evidence!.includes("s3:PutObject");
    if (mentions) assert.equal(f.ruleId, "scope-drift-trimmer/usage-not-observable", f.id);
  }
  assert.match(findingsOf(aws, "ci-deploy").find((f) => f.ruleId.endsWith("usage-not-observable"))!.evidence!, /IAM records no use of iam:PassRole/);
});

test("AWS: the analyzer's recommended policy is the draft when present", () => {
  const ci = findingsOf(aws, "ci-deploy").find((f) => f.id.endsWith(":iam:CreateUser"))!;
  assert.match(ci.remediation!, /^DRAFT\. /);
  assert.match(ci.remediation!, /CREATE_POLICY arn:aws:iam::123456789012:policy\/ci-deploy-policy: replace it with this policy/);
  assert.match(ci.remediation!, /"cloudformation:UpdateStack",/);
  const other = findingsOf(aws, "reports-reader").find((f) => f.ruleId.endsWith("unused-grant"))!;
  assert.match(other.remediation!, /- {3}"athena:StartQueryExecution",/, "no recommendation: the statement diff");
});

test("AWS: roles only, active findings only, and identity-level use is never inferred", () => {
  const names = aws.document.identities.map((i) => i.displayName).sort();
  assert.deepEqual(names, ["ci-deploy", "old-backup-role", "reports-reader"], "the IAM user and the archived finding are skipped");
  assert.equal(identity(aws, "ci-deploy").lastUsedAt, "2026-11-01T18:00:00.000Z");
  // reports-reader has only an unused-permission finding: its grants are judged, the role isn't.
  assert.equal("lastUsedAt" in identity(aws, "reports-reader"), false);
  assert.deepEqual(findingsOf(aws, "reports-reader").map((f) => f.ruleId).sort(), [
    "scope-drift-trimmer/unused-grant",
    "scope-drift-trimmer/usage-not-observable",
  ]);
  const backup = findingsOf(aws, "old-backup-role");
  assert.deepEqual(backup.map((f) => `${f.severity} ${f.ruleId}`), ["high scope-drift-trimmer/dormant-privileged-identity"]);
  assert.match(backup[0].evidence!, /Owner: not in the source data\./);
  assert.match(backup[0].evidence!, /^Source: findings\.json, last-accessed-old-backup-role\.json \(imported\)\. Window: 90 days/);
});

test("AWS: findings without the analyzer, truncated or unfinished reports and a missing ARN are refused", () => {
  const without = folder("aws").filter((f) => f.name !== "analyzer.json");
  assert.throws(() => run(without), /need the analyzer's window/);
  const la = fixture("aws/last-accessed-old-backup-role.json");
  assert.throws(() => run([{ ...la, content: la.content.replace('"IsTruncated": false', '"IsTruncated": true') }]), /truncated/);
  assert.throws(() => run([{ ...la, content: la.content.replace('"COMPLETED"', '"IN_PROGRESS"') }]), /not COMPLETED/);
  const noArn = JSON.parse(la.content);
  delete noArn.Arn;
  for (const s of noArn.ServicesLastAccessed) delete s.LastAuthenticatedEntity;
  assert.throws(() => run([{ name: "x.json", content: JSON.stringify(noArn) }]), /no role ARN/);
});

test("Entra: the planted app gets one critical dormant finding naming Mail.ReadWrite and Mail.Send", () => {
  const mine = findingsOf(entra, "legacy-invoice-sync");
  assert.equal(mine.length, 1);
  assert.equal(mine[0].ruleId, "scope-drift-trimmer/dormant-privileged-identity");
  assert.equal(mine[0].severity, "critical");
  assert.match(mine[0].title, /Mail\.ReadWrite, Mail\.Send/);
  assert.equal(entra.findings[0], mine[0]);
  assert.equal(identity(entra, "legacy-invoice-sync").lastUsedAt, null);
});

test("Entra: lastUsedAt is the latest sign-in timestamp, and offsets like -8:00 are read", () => {
  assert.equal(identity(entra, "reporting-dashboard").lastUsedAt, "2026-01-15T17:00:00.000Z");
  assert.equal(identity(entra, "hr-directory-reader").lastUsedAt, "2026-10-30T12:00:00.000Z");
});

test("Entra: an app that signed in inside the window has its grants usageKnown false, with the reason in evidence", () => {
  assert.equal(grant(entra, "hr-directory-reader", "User.ReadWrite.All").usageKnown, false);
  const [f] = findingsOf(entra, "hr-directory-reader");
  assert.equal(f.ruleId, "scope-drift-trimmer/usage-not-observable");
  assert.match(f.evidence!, /Entra records sign-ins per app, not per permission, and this app last signed in 2026-10-30T12:00:00\.000Z/);
  // No sign-in record at all is unknown too, never "never signed in".
  assert.equal(grant(entra, "orphan-webhook", "Mail.Send").usageKnown, false);
  assert.equal("lastUsedAt" in identity(entra, "orphan-webhook"), false);
  assert.match(findingsOf(entra, "orphan-webhook")[0].evidence!, /no sign-in activity record/);
});

test("Entra: delegated scopes are one grant each, and Microsoft's own service principals are left out", () => {
  const dash = identity(entra, "reporting-dashboard").grants!.map((g: Grant) => g.id);
  assert.deepEqual(dash, ["oauth2PermissionGrant/R3JhbnQtZXhhbXBsZS0x/User.Read", "oauth2PermissionGrant/R3JhbnQtZXhhbXBsZS0x/Files.ReadWrite.All"]);
  assert.match(findingsOf(entra, "reporting-dashboard")[0].remediation!, /DELETE https:\/\/graph\.microsoft\.com\/v1\.0\/oauth2PermissionGrants\/R3JhbnQtZXhhbXBsZS0x$/m);
  assert.equal(entra.document.identities.some((i) => i.displayName === "Microsoft Graph"), false);
});

test("Entra: secret values are dropped; credentials appear by key id only", () => {
  const out = JSON.stringify(entra.document);
  for (const secret of ["fixture-secret-text-not-real", "xQ7", "fixture-public-key-body", "fixture-thumbprint"]) {
    assert.ok(!out.includes(secret), secret);
  }
  assert.deepEqual(identity(entra, "legacy-invoice-sync").credentials, [
    { id: "passwordCredential/5e1f0c2a-3b4d-4e5f-8a6b-7c8d9e0f1a2b", type: "api-key", fingerprint: "5e1f0c2a-3b4d-4e5f-8a6b-7c8d9e0f1a2b", location: "platform", createdAt: "2023-02-14T09:00:00.000Z", expiresAt: "2027-02-14T09:00:00.000Z" },
  ]);
});

test("no rule calls a usageKnown: false grant unused in an import", () => {
  for (const r of [aws, entra]) {
    for (const f of r.findings) {
      const grants = r.document.identities.find((i) => i.id === f.identityId)!.grants!;
      for (const id of f.unusedGrantIds) assert.equal(grants.find((g) => g.id === id)!.usageKnown, true, f.id);
    }
  }
});

test("windows end at the data's time: a re-run a month or four later gives the same findings", () => {
  const shape = (r: typeof aws) => r.findings.map((f) => [f.id, f.severity, f.title, f.evidence, f.remediation]);
  for (const dir of ["aws", "entra", "github", "okta"]) {
    const first = run(folder(dir));
    for (const days of [30, 120]) {
      const later = new Date(NOW.getTime() + days * 86_400_000);
      assert.deepEqual(shape(analyze(folder(dir), { now: later })), shape(first), `${dir}, ${days} days later`);
      const output = { name: "inventory.json", content: JSON.stringify(first.document) };
      assert.deepEqual(shape(analyze(output, { now: later })), shape(first), `${dir} output, ${days} days later`);
    }
  }
});

test("the data's time: AWS's own timestamps, else exported-at.json, else the run's time, with a note", () => {
  const dataTime = (r: typeof aws) => (r.document.x!["scope-drift-trimmer"] as { dataTime: string }).dataTime;
  assert.equal(dataTime(aws), "2026-11-04T06:00:00.000Z", "the earliest analyzedAt or JobCompletionDate");
  assert.match(aws.summary, /as of 2026-11-04T06:00:00\.000Z$/m);
  assert.equal(dataTime(entra), "2026-11-05T00:00:00.000Z");
  assert.doesNotMatch(entra.summary, /run's time/);

  const unmarked = folder("entra").filter((f) => f.name !== "exported-at.json");
  const later = analyze(unmarked, { now: new Date("2026-12-05T00:00:00Z") });
  assert.equal(dataTime(later), "2026-12-05T00:00:00.000Z");
  assert.match(later.summary, /Windows end at this run's time: no export file records when its data was taken/);
  assert.notDeepEqual(later.findings.map((f) => f.evidence), entra.findings.map((f) => f.evidence), "without it, the window slides");

  const marker = (exportedAt: unknown) => ({ name: "exported-at.json", content: JSON.stringify({ exportedAt }) });
  assert.equal(dataTime(run([...unmarked, marker("2027-01-01T00:00:00Z")])), NOW.toISOString(), "never after the run");
  assert.equal(dataTime(run([...folder("aws"), marker("2026-11-01T00:00:00Z")])), "2026-11-01T00:00:00.000Z", "the earliest one wins");
  assert.throws(() => run([...unmarked, marker("last tuesday")]), /exported-at\.json: unreadable timestamp/);
  assert.throws(() => run([...unmarked, marker(20261105)]), /exported-at\.json: not an AWS, Entra ID, GitHub App installations or Okta export/);
});

test("export files and inventories don't mix, and an unknown file is refused by name", () => {
  const mixed = [fixture("estate.inventory.json"), ...folder("entra")];
  assert.throws(() => run(mixed), (e) => e instanceof InventoryError && /estate\.inventory\.json: not an AWS, Entra ID, GitHub App installations or Okta export/.test(e.message));
  assert.throws(() => run([...folder("aws"), { name: "notes.json", content: '{"hello": 1}' }]), /notes\.json: not an AWS, Entra ID, GitHub App installations or Okta export/);
  assert.throws(() => run([...folder("aws"), fixture("malformed.json")]), /malformed\.json: not valid JSON/);
});

test("re-analyzing an imported document keeps its sources and the AWS draft", () => {
  const again = analyze({ name: "out.json", content: JSON.stringify(aws.document) }, { now: NOW });
  assert.deepEqual(again.findings.map((f) => [f.id, f.evidence, f.remediation]), aws.findings.map((f) => [f.id, f.evidence, f.remediation]));
});

const github = run(folder("github"));

test("GitHub: each App installation is an oauth-app with one grant per permission, none of them judged", () => {
  assert.equal(validateInventory(github.document), null);
  assert.deepEqual(github.document.identities.map((i) => [i.id, i.kind, i.displayName, i.status]), [
    ["github:installation/61001", "oauth-app", "repo-bootstrapper", "active"],
    ["github:installation/61002", "oauth-app", "release-drafter-bot", "active"],
    ["github:installation/61003", "oauth-app", "metrics-reader", "disabled"],
  ]);
  assert.deepEqual(identity(github, "release-drafter-bot").grants!.map((g) => [g.permission, g.resource, g.access]), [
    ["contents:write", "github:org/example-org/repos (selected)", "write"],
    ["pull_requests:write", "github:org/example-org/repos (selected)", "write"],
    ["metadata:read", "github:org/example-org/repos (selected)", "read"],
  ]);
  assert.ok(github.document.identities.flatMap((i) => i.grants!).every((g) => g.usageKnown === false));
  assert.ok(github.findings.every((f) => f.unusedGrantIds.length === 0), "nothing is called unused");
  assert.match(github.summary, /as of 2026-11-05T00:00:00\.000Z$/m);
  assert.ok(!JSON.stringify(github.document).includes("fixture-client-id"), "the client id isn't carried");
});

test("GitHub: write and admin permissions are use-not-observable; administration gets the narrowing", () => {
  assert.deepEqual(github.findings.map((f) => f.id), [
    "scope-drift-trimmer/narrower-permission-available:github:installation/61001:permission/administration",
    "scope-drift-trimmer/usage-not-observable:github:installation/61001",
    "scope-drift-trimmer/usage-not-observable:github:installation/61002",
  ], "metrics-reader holds read permissions only");
  const [narrow, hidden] = findingsOf(github, "repo-bootstrapper");
  assert.match(narrow.evidence!, /^Source: installations-1\.json \(imported\)\. /);
  assert.match(narrow.remediation!, /^DRAFT\. A human reviews and runs this\./);
  assert.match(narrow.remediation!, /# GitHub App installation 61001 \(repo-bootstrapper\)\nBefore:\n {2}administration: write\nAfter:\n {2}repository_creation: write\n/);
  assert.match(hidden.evidence!, /administration:write \(GitHub records no per-permission use for App permissions\)/);
  assert.match(findingsOf(github, "release-drafter-bot")[0].evidence!, /contents:write .*; pull_requests:write /);
});

test("GitHub: only the installations page is read; token, SSO and deploy-key pages are refused by name", () => {
  const pats = { name: "personal-access-tokens-1.json", content: JSON.stringify([{ id: 1, token_id: 2, token_name: "ci", owner: { login: "dev-one" } }]) };
  assert.throws(() => run([...folder("github"), pats]), /personal-access-tokens-1\.json: not an AWS, Entra ID, GitHub App installations or Okta export/);
  const org = { name: "org.json", content: JSON.stringify({ login: "example-org", type: "Organization" }) };
  assert.throws(() => run([...folder("github"), org]), /org\.json: not an AWS, Entra ID, GitHub App installations or Okta export/);
});

const okta = run(folder("okta"));

test("Okta: service apps only, with ids the grant revoke can use", () => {
  assert.equal(validateInventory(okta.document), null);
  assert.deepEqual(okta.document.identities.map((i) => i.displayName).sort(), ["audit-exporter", "group-sync-reader", "stale-offboarding-bot", "user-provisioner"], "the web app is skipped");
  assert.equal(identity(okta, "user-provisioner").id, "okta:app/0oa1oktasvc00001");
  assert.deepEqual(identity(okta, "user-provisioner").grants!.map((g) => g.permission), ["okta.users.manage", "okta.users.read", "okta.groups.manage"], "the revoked grant is skipped");
  assert.equal(grant(okta, "user-provisioner", "okta.users.manage").id, "oag1oktagrant0101");
  assert.deepEqual(okta.document.x!["scope-drift-trimmer"], {
    dataTime: "2026-11-05T00:00:00.000Z",
    sources: {
      "okta:app/0oa1oktasvc00001": ["clients.json", "grants-0oa1oktasvc00001.json", "system-log.json"],
      "okta:app/0oa1oktasvc00002": ["clients.json", "grants-others.json", "system-log.json"],
      "okta:app/0oa1oktasvc00003": ["clients.json", "grants-others.json", "system-log.json"],
      "okta:app/0oa1oktasvc00004": ["clients.json", "grants-others.json", "system-log.json"],
    },
    oktaReadOnly: { "okta:app/0oa1oktasvc00002": ["oag1oktagrant0201"] },
  });
});

test("Okta: a scope is used when a token carried it, and unused when no token in 90 days did", () => {
  const used = grant(okta, "user-provisioner", "okta.users.manage");
  assert.deepEqual([used.usageKnown, used.lastUsedAt, used.observationDays], [true, "2026-11-01T08:00:00.000Z", 90]);
  assert.equal(identity(okta, "user-provisioner").lastUsedAt, "2026-11-01T08:00:05.000Z");
  const mine = findingsOf(okta, "user-provisioner");
  assert.deepEqual(mine.map((f) => f.id), ["scope-drift-trimmer/unused-grant:okta:app/0oa1oktasvc00001:oag1oktagrant0103"], "users.manage wrote, so only groups.manage is flagged");
  assert.match(mine[0].evidence!, /^Source: clients\.json, grants-0oa1oktasvc00001\.json, system-log\.json \(imported\)\. Window: 90 days, 2026-08-07 to 2026-11-05/);
  assert.match(mine[0].remediation!, /DELETE https:\/\/\{yourOktaDomain\}\/api\/v1\/apps\/0oa1oktasvc00001\/grants\/oag1oktagrant0103$/);
  assert.doesNotMatch(mine[0].remediation!, /POST/);
});

test("Okta: a .manage scope in tokens with no write event is a narrowing, marked inference, never unused", () => {
  const g = grant(okta, "group-sync-reader", "okta.groups.manage");
  assert.equal(g.lastUsedAt, "2026-10-20T03:00:00.000Z", "the failed token request doesn't count as carrying a scope");
  const [f, ...rest] = findingsOf(okta, "group-sync-reader");
  assert.equal(rest.length, 0);
  assert.equal(f.ruleId, "scope-drift-trimmer/narrower-permission-available");
  assert.equal(f.severity, "medium");
  assert.match(f.evidence!, /no group\.\* event by the app in the window/, "an admin's group event isn't the app's");
  assert.match(f.evidence!, /Inference: .*event-to-scope mapping is this tool's \(version \d{4}-\d\d-\d\d\).*debugData\.grantedScopes/);
  assert.match(f.evidence!, /does not claim the grant is unused/);
  assert.match(f.remediation!, /POST https:\/\/\{yourOktaDomain\}\/api\/v1\/apps\/0oa1oktasvc00002\/grants \{"issuer": "https:\/\/\{yourOktaDomain\}", "scopeId": "okta\.groups\.read"\}\n# Revoke okta\.groups\.manage from group-sync-reader\nDELETE https:\/\/\{yourOktaDomain\}\/api\/v1\/apps\/0oa1oktasvc00002\/grants\/oag1oktagrant0201/);
});

test("Okta: no event in the window makes the app dormant; events outside it are ignored", () => {
  assert.equal(identity(okta, "stale-offboarding-bot").lastUsedAt, null);
  const [f, ...rest] = findingsOf(okta, "stale-offboarding-bot");
  assert.equal(rest.length, 0);
  assert.equal(`${f.severity} ${f.ruleId}`, "high scope-drift-trimmer/dormant-privileged-identity");
  assert.match(f.title, /holds okta\.users\.manage$/);
  assert.match(f.evidence!, /Owner: not in the source data\./);
});

test("Okta: tokens that don't record their scopes, or no System Log at all, leave every grant unknown", () => {
  assert.equal(grant(okta, "audit-exporter", "okta.users.manage").usageKnown, false);
  const [f] = findingsOf(okta, "audit-exporter");
  assert.equal(f.ruleId, "scope-drift-trimmer/usage-not-observable");
  assert.match(f.evidence!, /no access-token events that record their scopes/);

  const noLog = run(folder("okta").filter((file) => file.name !== "system-log.json"));
  assert.ok(noLog.document.identities.flatMap((i) => i.grants!).every((g) => g.usageKnown === false));
  assert.ok(noLog.document.identities.every((i) => !("lastUsedAt" in i)), "no log is unknown use, not no use");
  assert.ok(noLog.findings.every((f) => f.ruleId === "scope-drift-trimmer/usage-not-observable"));
  assert.match(noLog.findings[0].evidence!, /the export holds no Okta System Log/);
});

test("Okta: the client secret never reaches the output", () => {
  const out = JSON.stringify(okta.document);
  assert.ok(!out.includes("fixture-client-secret-not-real"));
  assert.ok(!out.includes("client_secret"));
});

test("no rule calls a usageKnown: false grant unused in an Okta import", () => {
  for (const f of okta.findings) {
    const grants = okta.document.identities.find((i) => i.id === f.identityId)!.grants!;
    for (const id of f.unusedGrantIds) assert.equal(grants.find((g) => g.id === id)!.usageKnown, true, f.id);
  }
  const again = analyze({ name: "out.json", content: JSON.stringify(okta.document) }, { now: NOW });
  assert.deepEqual(again.findings.map((f) => [f.id, f.evidence, f.remediation]), okta.findings.map((f) => [f.id, f.evidence, f.remediation]), "re-analysis keeps the narrowing");
});

test("an Okta API token, a v0.2 api-key kind, is written as kind other in the v0.1 import", () => {
  const tokens = [{ id: "00Tfakeapitoken001", name: "ci-deploy", userId: "00u1fake", created: "2025-06-01T00:00:00.000Z", expiresAt: "2026-12-01T00:00:00.000Z", tokenWindow: "P30D" }];
  const doc = run([{ name: "api-tokens-1.json", content: JSON.stringify(tokens) }]).document;
  assert.equal(validateInventory(doc), null);
  assert.deepEqual(doc.identities.map((i) => [i.id, i.kind]), [["okta:api-token/00Tfakeapitoken001", "other"]]);
  assert.equal("usageLevel" in doc.identities[0], false);
});
