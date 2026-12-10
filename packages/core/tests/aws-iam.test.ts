import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { awsMapper, validateInventory, type InputFile } from "../src/index.ts";

// Fictional IAM role-inventory pages: two GetAccountAuthorizationDetails pages (the second holds
// the AWS managed policy) and two GetRole responses. Planted: `ci-deploy` holds
// AdministratorAccess; `old-backup-role` hasn't been used in IAM's 400-day window; a
// service-linked role, which belongs to AWS, is skipped.
const DIR = new URL("./fixtures/aws-iam/", import.meta.url);
const files = (): InputFile[] => readdirSync(DIR).map((name) => ({ name, content: readFileSync(new URL(name, DIR), "utf8") }));
const A = "arn:aws:iam::123456789012:role";

test("the role inventory becomes one identity per role, policy grants graded by their Allow statements", () => {
  const ids = awsMapper.parse(files());
  assert.deepEqual(ids.map((i) => i.id), [`aws:${A}/ci-deploy`, `aws:${A}/old-backup-role`], "service-linked role skipped");
  const [ci, backup] = ids;
  assert.deepEqual(ci.grants!.map((g) => [g.permission, g.access, g.usageKnown]), [
    ["artifacts-read", "read", false],
    ["AdministratorAccess", "admin", false],
  ]);
  assert.equal(ci.grants![0].id, `${A}/ci-deploy#inline/artifacts-read`);
  assert.deepEqual([ci.createdAt, ci.lastUsedAt, ci.usageLevel], ["2025-02-01T10:00:00.000Z", "2026-11-01T12:00:00.000Z", "per-identity"]);
  // URL-encoded document, s3:Put* write; no use in the tracking period reads as null, not unknown.
  assert.deepEqual(backup.grants!.map((g) => [g.id, g.access]), [["arn:aws:iam::123456789012:policy/backup-writer", "write"]]);
  assert.equal(backup.lastUsedAt, null);
  const doc = { schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities: ids };
  assert.equal(validateInventory(doc), null);
});

test("without GetRole pages a role's use is unknown, and a policy whose document wasn't exported grades other", () => {
  const only = files().filter((f) => f.name === "authorization-details-1.json");
  const ci = awsMapper.parse(only)[0];
  assert.equal("lastUsedAt" in ci, false);
  assert.equal(ci.usageLevel, "none");
  assert.equal(ci.grants!.find((g) => g.permission === "AdministratorAccess")!.access, "other");
});

test("an Allow with NotAction is admin; a page with only Deny statements grants nothing broader than other", () => {
  const page = (doc: object) => ({ name: "p.json", content: JSON.stringify({ RoleDetailList: [{ Arn: `${A}/x`, Path: "/", RoleName: "x", RolePolicyList: [{ PolicyName: "p", PolicyDocument: doc }] }] }) });
  const grade = (doc: object) => awsMapper.parse([page(doc)])[0].grants![0].access;
  assert.equal(grade({ Statement: [{ Effect: "Allow", NotAction: "iam:*", Resource: "*" }] }), "admin");
  assert.equal(grade({ Statement: { Effect: "Deny", Action: "*", Resource: "*" } }), "other");
  assert.equal(grade({ Statement: [{ Effect: "Allow", Action: ["kms:*"], Resource: "*" }] }), "admin");
  assert.equal(grade({ Statement: [{ Effect: "Allow", Action: ["ec2:Describe*", "s3:*"], Resource: "*" }] }), "write");
});
