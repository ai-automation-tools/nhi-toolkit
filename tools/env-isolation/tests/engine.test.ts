import { strict as assert } from "node:assert";
import { test } from "node:test";
import { validateInventory, type Identity, type Inventory } from "@nhi-toolkit/core";
import { analyze, RULES } from "../src/engine.ts";

const doc = (identities: Identity[]): Inventory => ({ schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities });
const id = (key: string, extra: Partial<Identity> = {}): Identity => ({ id: `t:${key}`, kind: "service-account", platform: "t", displayName: key, status: "active", ...extra });
const grant = (resource: string) => ({ id: `g-${resource}`, resource, permission: "Contributor" });
const key = (fingerprint: string, extra = {}) => [{ id: `k-${fingerprint}`, type: "api-key" as const, fingerprint, ...extra }];
const MAP = { prod: ["/prod-", "^prod-"], dev: ["/dev-"] };

test("a dev identity holding a prod grant, and an identity spanning prod and dev", () => {
  const r = analyze(doc([
    id("svc-deploy-ci", { tags: ["env:dev"], grants: [grant("/subscriptions/dev-app"), grant("/subscriptions/prod-core")] }),
    id("svc-batch", { tags: ["env:production"], grants: [grant("/subscriptions/prod-core"), grant("/subscriptions/dev-app")] }),
    id("svc-app-dev", { tags: ["env:dev"], grants: [grant("/subscriptions/dev-app")] }),
    id("svc-app-prod", { tags: ["env:prod"], grants: [grant("/subscriptions/prod-core")] }),
    id("svc-old", { status: "disabled", tags: ["env:dev"], grants: [grant("/subscriptions/prod-core")] }),
  ]), MAP);
  assert.deepEqual(r.findings.map((f) => [f.ruleId, f.identityId, f.severity]), [
    [RULES.reaches, "t:svc-deploy-ci", "high"],
    [RULES.spans, "t:svc-batch", "high"],
  ]);
  assert.match(r.findings[0].evidence!, /is dev but holds Contributor on \/subscriptions\/prod-core, which is prod\.$/);
  assert.deepEqual(r.summary, { checked: 4, withEnvironment: 4, withoutEnvironment: 0, crossing: 2 });
  assert.deepEqual(r.notes, []);
});

test("one credential fingerprint in two environments; revoked, same-environment and unknown pass", () => {
  const fp = "3f9a1c0b7d2e";
  const r = analyze(doc([
    id("key-orders-test", { tags: ["env:test"], credentials: key(fp) }),
    id("key-orders-live", { tags: ["env:prod"], credentials: key(fp) }),
    id("key-old", { tags: ["env:dev"], credentials: key(fp, { revokedAt: "2026-10-01T00:00:00Z" }) }),
    id("key-a", { tags: ["env:dev"], credentials: key("aaaaaaaaaaaa") }),
    id("key-b", { tags: ["env:dev"], credentials: key("aaaaaaaaaaaa") }),
    id("key-c", { credentials: key("bbbbbbbbbbbb") }),
    id("key-d", { tags: ["env:prod"], credentials: key("bbbbbbbbbbbb") }),
  ]));
  assert.deepEqual(r.findings.map((f) => [f.ruleId, f.identityId]), [[RULES.credential, "t:key-orders-test"], [RULES.credential, "t:key-orders-live"]]);
  assert.match(r.findings[0].evidence!, /\(test\) is also held by "key-orders-live" \(prod\)\.$/);
  assert.equal(new Set(r.findings.map((f) => f.id)).size, 2);
});

test("linked records with different environments are reported once; the env map names environments", () => {
  const r = analyze(doc([
    id("prod-billing", { links: [{ rel: "same-as", target: "t:billing-dev" }] }),
    id("billing-dev", { tags: ["Env:Dev"], links: [{ rel: "same-as", target: "t:prod-billing" }] }),
    id("same-a", { tags: ["env:dev"], links: [{ rel: "same-as", target: "t:same-b" }] }),
    id("same-b", { tags: ["env:dev"] }),
    id("untagged"),
  ]), MAP);
  assert.deepEqual(r.findings.map((f) => [f.ruleId, f.identityId, f.severity]), [[RULES.linked, "t:billing-dev", "medium"]]);
  assert.deepEqual(r.summary, { checked: 5, withEnvironment: 4, withoutEnvironment: 1, crossing: 1 });
  assert.match(r.notes[0], /^1 of 5 active identities have no environment/);
  assert.equal(validateInventory({ ...doc([]), findings: r.findings }), null);
});

test("a bad env map is an error naming the problem", () => {
  assert.throws(() => analyze(doc([]), { qa2: ["x"] }), /"qa2" is not an environment/);
  assert.throws(() => analyze(doc([]), { prod: ["("] }), /not a valid pattern/);
  assert.throws(() => analyze(doc([]), []), /must be an object/);
});
