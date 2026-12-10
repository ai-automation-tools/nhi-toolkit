import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { Identity, Inventory } from "@nhi-toolkit/core";
import { diffSnapshots, formatDiff } from "../src/diff.ts";

const ID = (id: string, extra: Partial<Identity> = {}): Identity => ({
  id, kind: "service-account", platform: "okta", displayName: id, status: "active", ...extra,
} as Identity);
const doc = (identities: Identity[], complete = true): Inventory => ({
  schemaVersion: "0.2",
  generatedAt: "2026-12-10T00:00:00Z",
  producer: { name: "t", version: "0" },
  identities,
  syncs: [{ instance: "okta:demo", connector: "okta", startedAt: "2026-12-10T00:00:00Z", complete }],
});

const BEFORE = doc([
  ID("okta:app/1", {
    lastUsedAt: "2026-11-01T00:00:00Z",
    source: { instance: "okta:demo", connector: "okta", syncedAt: "2026-12-01T00:00:00Z" },
    grants: [
      { id: "g1", resource: "okta:org", permission: "okta.users.read", lastUsedAt: "2026-11-01T00:00:00Z" },
      { id: "g2", resource: "okta:org", permission: "okta.groups.manage" },
    ],
    credentials: [{ id: "c1", type: "api-key" }],
  }),
  ID("okta:app/2"),
]);

const AFTER = doc([
  ID("okta:app/1", {
    status: "disabled",
    lastUsedAt: "2026-12-01T00:00:00Z",
    source: { instance: "okta:demo", connector: "okta", syncedAt: "2026-12-10T00:00:00Z" },
    grants: [
      // Same content, keys in another order: not a change.
      { permission: "okta.users.read", resource: "okta:org", id: "g1", lastUsedAt: "2026-12-01T00:00:00Z" },
      { id: "g3", resource: "okta:org", permission: "okta.apps.manage" },
    ],
    credentials: [{ id: "c1", type: "api-key", expiresAt: "2027-01-01T00:00:00Z" }],
  }),
  ID("okta:app/3"),
]);

test("added, removed and changed identities, grants and credentials, with use times apart", () => {
  const d = diffSnapshots(BEFORE, AFTER);
  assert.deepEqual(d.identities, { added: ["okta:app/3"], removed: ["okta:app/2"], changed: [{ id: "okta:app/1", fields: ["status"] }] });
  assert.deepEqual(d.grants, { added: ["okta:app/1#g3"], removed: ["okta:app/1#g2"], changed: [] });
  assert.deepEqual(d.credentials, { added: [], removed: [], changed: [{ id: "okta:app/1#c1", fields: ["expiresAt"] }] });
  assert.deepEqual(d.volatile.sort(), ["okta:app/1 lastUsedAt", "okta:app/1#g1 lastUsedAt"]);
  assert.equal(d.partial, false);
  assert.deepEqual(formatDiff(d), [
    "+ identity okta:app/3",
    "- identity okta:app/2",
    "~ identity okta:app/1: status",
    "+ grant okta:app/1#g3",
    "- grant okta:app/1#g2",
    "~ credential okta:app/1#c1: expiresAt",
    "  2 use time(s) moved",
  ]);
});

test("a partial sync never reports a removal", () => {
  const d = diffSnapshots(BEFORE, { ...AFTER, syncs: [{ ...AFTER.syncs![0], complete: false }] });
  assert.deepEqual([d.identities.removed, d.grants.removed, d.credentials.removed], [[], [], []]);
  assert.deepEqual(d.identities.added, ["okta:app/3"]);
  assert.equal(d.partial, true);
  assert.match(formatDiff(d).at(-1)!, /partial: removals are not reported/);
});

test("the same snapshot twice has no changes", () => {
  const d = diffSnapshots(BEFORE, BEFORE);
  assert.deepEqual(formatDiff(d), []);
});
