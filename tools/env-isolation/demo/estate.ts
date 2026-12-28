// The demo's fictional estate: two identities that cross environments, a pair that shares a
// credential, and a correctly split pair that shows clean. Every name and fingerprint is made up.
import type { Identity, Inventory } from "@nhi-toolkit/core";

const id = (key: string, extra: Partial<Identity> = {}): Identity => ({ id: `demo:${key}`, kind: "service-account", platform: "demo-cloud", displayName: key, status: "active", ...extra });
const grant = (resource: string, permission: string) => ({ id: `${resource}#${permission}`, resource, permission });

export const ENV_MAP = { prod: ["/prod-"], dev: ["/dev-"] };

export const estate: Inventory = {
  schemaVersion: "0.2",
  generatedAt: "2026-12-18T00:00:00Z",
  producer: { name: "env-isolation-demo", version: "0" },
  identities: [
    id("svc-deploy-ci", { tags: ["env:dev"], grants: [grant("/subscriptions/dev-core", "Contributor"), grant("/subscriptions/prod-core", "Contributor")] }),
    id("svc-batch-runner", { tags: ["env:prod"], grants: [grant("/subscriptions/prod-core", "Reader"), grant("/subscriptions/dev-core", "Reader")] }),
    id("key-orders-test", { kind: "api-key", tags: ["env:test"], credentials: [{ id: "k1", type: "api-key", fingerprint: "7c1e90ab42d3" }] }),
    id("key-orders-live", { kind: "api-key", tags: ["env:prod"], credentials: [{ id: "k2", type: "api-key", fingerprint: "7c1e90ab42d3" }] }),
    id("svc-app-dev", { tags: ["env:dev"], grants: [grant("/subscriptions/dev-core", "Contributor")], credentials: [{ id: "k3", type: "api-key", fingerprint: "a41f3d0c9e57" }] }),
    id("svc-app-prod", { tags: ["env:prod"], grants: [grant("/subscriptions/prod-core", "Contributor")], credentials: [{ id: "k4", type: "api-key", fingerprint: "e2b86f1d03aa" }] }),
    id("svc-untagged"),
  ],
};
