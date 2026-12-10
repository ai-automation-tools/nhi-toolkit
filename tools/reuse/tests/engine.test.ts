import { strict as assert } from "node:assert";
import { test } from "node:test";
import { validateInventory, type Identity, type Inventory } from "@nhi-toolkit/core";
import { analyze, RULES } from "../src/engine.ts";

const doc = (identities: Identity[]): Inventory => ({ schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities });
const id = (key: string, extra: Partial<Identity> = {}): Identity => ({ id: `t:${key}`, kind: "service-account", platform: "t", displayName: key, status: "active", ...extra });

test("a vaulted account two workloads retrieve, and a key on two apps; one user, revoked and disabled pass", () => {
  const d = doc([
    id("svc-sql", { links: [{ rel: "used-by", target: "t:report-builder" }, { rel: "used-by", target: "t:etl" }, { rel: "used-by", target: "t:etl" }] }),
    id("svc-ftp", { links: [{ rel: "used-by", target: "t:old-ftp-sync" }] }),
    id("report-builder"), id("etl"),
    id("app-a", { credentials: [{ id: "k1", type: "api-key", fingerprint: "3f9a1c0b7d2e" }] }),
    id("app-b", { credentials: [{ id: "k2", type: "api-key", fingerprint: "3f9a1c0b7d2e" }] }),
    id("app-c", { credentials: [{ id: "k3", type: "api-key", fingerprint: "3f9a1c0b7d2e", revokedAt: "2026-10-01T00:00:00Z" }] }),
    id("app-d", { status: "disabled", credentials: [{ id: "k4", type: "api-key", fingerprint: "3f9a1c0b7d2e" }] }),
  ]);
  const r = analyze(d);
  assert.deepEqual(r.findings.map((f) => [f.ruleId, f.identityId, f.severity]), [
    [RULES.vault, "t:svc-sql", "medium"],
    [RULES.credential, "t:app-a", "high"],
    [RULES.credential, "t:app-b", "high"],
  ]);
  assert.match(r.findings[0].evidence!, /2 workloads: "report-builder", "etl"\.$/);
  assert.match(r.findings[1].evidence!, /also held by "app-b"\.$/);
  assert.deepEqual(r.summary, { checked: 7, sharedVaultAccounts: 1, sharedCredentials: 1 });
  assert.equal(validateInventory({ ...d, findings: r.findings }), null);
});
