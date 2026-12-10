import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { githubMapper, validateInventory, type Credential, type Identity, type Inventory } from "@nhi-toolkit/core";
import { analyze, RULES } from "../src/engine.ts";

const NOW = new Date("2026-11-05T00:00:00Z");
const doc = (identities: Identity[]): Inventory => ({ schemaVersion: "0.2", generatedAt: NOW.toISOString(), producer: { name: "t", version: "0" }, identities });
const id = (name: string, credentials: Credential[], status = "active"): Identity =>
  ({ id: `aws:user/${name}`, kind: "service-account", platform: "aws", displayName: name, status, credentials });

test("old, unexpiring and unused secrets; vault-rotated, expired, revoked and undated ones are left alone", () => {
  const d = doc([
    id("svc-ancient", [{ id: "AKIA1", type: "access-key", createdAt: "2024-01-01T00:00:00Z", lastUsedAt: "2026-11-01T00:00:00Z" }]),
    id("svc-rotated", [{ id: "AKIA2", type: "access-key", createdAt: "2020-01-01T00:00:00Z", rotatedAt: "2026-10-01T00:00:00Z", expiresAt: "2027-10-01T00:00:00Z" }]),
    id("svc-unused", [{ id: "k3", type: "ssh-key", createdAt: "2026-09-15T00:00:00Z", lastUsedAt: null }]),
    id("svc-vaulted", [{ id: "pw", type: "password", location: "vault", createdAt: "2019-01-01T00:00:00Z", rotationPolicy: "cpm" }]),
    id("svc-expired", [{ id: "k5", type: "api-key", createdAt: "2020-01-01T00:00:00Z", expiresAt: "2025-01-01T00:00:00Z" }]),
    id("svc-revoked", [{ id: "k6", type: "api-key", createdAt: "2020-01-01T00:00:00Z", revokedAt: "2021-01-01T00:00:00Z" }]),
    id("svc-undated", [{ id: "k7", type: "certificate" }]),
    id("svc-off", [{ id: "k8", type: "api-key", createdAt: "2020-01-01T00:00:00Z" }], "disabled"),
  ]);
  const r = analyze(d, { now: NOW });
  assert.deepEqual(r.findings.map((f) => [f.ruleId, f.identityId, f.severity]), [
    [RULES.noExpiry, "aws:user/svc-ancient", "low"],
    [RULES.old, "aws:user/svc-ancient", "high"],
    [RULES.unused, "aws:user/svc-unused", "medium"],
  ]);
  assert.match(r.findings[1].evidence!, /issued 2024-01-01, 1039 days ago; the limit is 90/);
  assert.deepEqual(r.summary, { secrets: 5, vaultRotated: 1, undated: 1, tooOld: 1, noExpiry: 1, neverUsed: 1, targetArchived: 0 });
  assert.deepEqual(r.notes, ["1 secret(s) carry no creation or rotation date, so their age isn't judged."]);
  assert.equal(validateInventory({ ...d, findings: r.findings }), null);
  assert.deepEqual(analyze(d, { now: NOW, maxAgeDays: 2000 }).findings.map((f) => f.ruleId), [RULES.noExpiry, RULES.unused]);
});

test("over core's GitHub pages: the deploy key nobody used since 2020 and the token that never expires", () => {
  const dir = new URL("../../../packages/core/tests/fixtures/github/", import.meta.url);
  const ids = githubMapper.parse(readdirSync(dir).map((name) => ({ name, content: readFileSync(new URL(name, dir), "utf8") })));
  const r = analyze(doc(ids), { now: NOW });
  assert.ok(r.findings.some((f) => f.ruleId === RULES.unused && f.identityId === "github:deploy-key/infra-config/62"));
  assert.ok(r.findings.some((f) => f.ruleId === RULES.noExpiry && f.identityId === "github:pat/7001"));
});

test("a secret whose target is archived is reported for removal", () => {
  const i = { id: "github:deploy-key/old-site/9", kind: "other", platform: "github", displayName: "old-site: publish", status: "active",
    tags: ["deploy-key", "target-archived"], credentials: [{ id: "deploy-key/9", type: "ssh-key", createdAt: "2026-11-20T00:00:00Z", lastUsedAt: "2026-11-21T00:00:00Z" }] };
  const r = analyze({ schemaVersion: "0.2", generatedAt: NOW.toISOString(), producer: { name: "t", version: "0" }, identities: [i] } as never, { now: NOW });
  assert.deepEqual(r.findings.map((f) => [f.ruleId, f.severity]), [[RULES.retired, "low"]]);
  assert.equal(r.summary.targetArchived, 1);
});
