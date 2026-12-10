import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { awsMapper, validateInventory, type InputFile } from "../src/index.ts";

// Fictional account. Planted: `legacy-deployer` is an IAM user with AdministratorAccess and a 2019
// access key never used; `dana` has a console password, so she's a person and isn't read.
const DIR = new URL("./fixtures/aws-iam-users/", import.meta.url);
const files = (): InputFile[] => readdirSync(DIR).map((name) => ({ name, content: readFileSync(new URL(name, DIR), "utf8") }));

test("IAM users without a console password, with their own and their groups' policies and active keys", () => {
  const ids = awsMapper.parse(files());
  const by = Object.fromEntries(ids.map((i) => [i.displayName, i]));
  assert.deepEqual(Object.keys(by).sort(), ["legacy-deployer", "svc-reports"]);
  assert.deepEqual(by["legacy-deployer"].grants!.map((g) => [g.permission, g.access]), [["AdministratorAccess", "admin"]]);
  assert.deepEqual(by["svc-reports"].grants!.map((g) => [g.id, g.access]), [
    ["arn:aws:iam::123456789012:user/svc-reports#inline/put-reports", "write"],
    ["group/readers/arn:aws:iam::aws:policy/ReadOnlyAccess", "read"],
  ]);
  assert.deepEqual(by["svc-reports"].credentials, [{
    id: "access-key/AKIAFAKEKEY000000001", type: "access-key", fingerprint: "AKIAFAKEKEY000000001", location: "unknown",
    createdAt: "2026-08-01T00:00:00.000Z", expiresAt: null, lastUsedAt: "2026-11-03T10:00:00.000Z",
  }], "the inactive key isn't a credential");
  assert.deepEqual([by["legacy-deployer"].credentials![0].lastUsedAt, by["legacy-deployer"].lastUsedAt], [null, null]);
  assert.deepEqual([by["svc-reports"].lastUsedAt, by["svc-reports"].tags], ["2026-11-03T10:00:00.000Z", ["iam-user"]]);
  assert.equal(validateInventory({ schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities: ids }), null);
});

test("without the console-users page no user is read: a folder can't say who is a person", () => {
  const ids = awsMapper.parse(files().filter((f) => f.name !== "console-users.json"));
  assert.deepEqual(ids, []);
});
