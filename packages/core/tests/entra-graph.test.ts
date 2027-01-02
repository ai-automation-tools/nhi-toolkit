import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { entraMapper, validateInventory, type InputFile } from "../src/index.ts";

// Fictional Graph pages as `nhi sync entra:…` pulls them: two service-principal pages, an
// application with a client secret and a GitHub federated credential, and an Entra Agent ID
// agent identity. Microsoft Graph's own service principal is skipped as first-party.
const DIR = new URL("./fixtures/entra-graph/", import.meta.url);
const files = (): InputFile[] =>
  readdirSync(DIR).filter((n) => n !== "exported-at.json").map((name) => ({ name, content: readFileSync(new URL(name, DIR), "utf8") }));
const AS_OF = new Date("2026-11-05T00:00:00Z");

test("every page is one the mapper reads", () => {
  for (const f of files()) assert.equal(entraMapper.accepts(JSON.parse(f.content)), true, f.name);
});

test("applications' credentials and federated credentials join their service principal; secret material never does", () => {
  const ids = entraMapper.parse(files(), AS_OF);
  assert.equal(validateInventory({ schemaVersion: "0.2", generatedAt: AS_OF.toISOString(), producer: { name: "t", version: "0" }, identities: ids }), null);
  assert.deepEqual(ids.map((i) => [i.displayName, i.kind]).sort(), [["build-agent", "ai-agent"], ["reports-reader", "oauth-app"], ["svc-invoice-export", "oauth-app"]]);
  const invoice = ids.find((i) => i.displayName === "svc-invoice-export")!;
  // A delegated sign-in through an app with application permissions only: a person used it.
  assert.deepEqual(ids.find((i) => i.displayName === "reports-reader")!.tags, ["interactive-use:2026-11-04"]);
  assert.deepEqual(invoice.tags, ["oidc-trust:token.actions.githubusercontent.com|repo:example/invoices:ref:refs/heads/main"]);
  assert.deepEqual(invoice.credentials, [
    {
      id: "application/passwordCredential/c3c3c3c3-0000-4000-8000-000000000001", type: "api-key",
      fingerprint: "c3c3c3c3-0000-4000-8000-000000000001", location: "platform",
      createdAt: "2024-03-01T00:00:00.000Z", expiresAt: "2027-03-01T00:00:00.000Z",
    },
    { id: "federatedIdentityCredential/f1f1f1f1-0000-4000-8000-000000000001", type: "other", location: "platform" },
  ]);
  assert.equal(invoice.owner, null);
  assert.equal(invoice.lastUsedAt, "2026-06-01T00:00:00.000Z");
  assert.deepEqual(invoice.grants!.map((g) => [g.permission, g.access, g.usageKnown]), [["Directory.ReadWrite.All", "admin", true]]);
  const text = JSON.stringify(ids);
  assert.doesNotMatch(text, /Xq7|secretText|"hint"/, "no hint or secret text copied");
});

test("an agent identity listed on both pages is one identity", () => {
  const page = files().find((f) => f.name === "service-principals-2.json")!;
  const doc = JSON.parse(page.content);
  doc.value.push({ id: "9a1b2c3d-0000-4000-8000-00000000b002", appId: "5e5e0000-0000-4000-8000-0000000000e2", displayName: "build-agent", servicePrincipalType: "Application", accountEnabled: true, appRoles: [], appOwnerOrganizationId: "0f0e0d0c-0000-4000-8000-00000000c0de" });
  const ids = entraMapper.parse(files().map((f) => (f.name === page.name ? { ...f, content: JSON.stringify(doc) } : f)), AS_OF);
  assert.deepEqual(ids.filter((i) => i.displayName === "build-agent").map((i) => i.kind), ["ai-agent"]);
});

test("a service principal carries its appId as an exact key", () => {
  const sp = entraMapper.parse(files(), AS_OF).find((i) => i.displayName === "svc-invoice-export")!;
  assert.deepEqual(sp.correlationKeys, ["appid:5e5e0000-0000-4000-8000-0000000000e1"]);
});

test("a service principal published by another tenant is tagged third-party, with its publisher", () => {
  const page = (name: string, value: unknown[]) => ({ name, content: JSON.stringify({ value }) });
  const own = "0f0e0d0c-0000-4000-8000-00000000c0de";
  const vendor = "7a7a7a7a-0000-4000-8000-0000000000aa";
  const ids = entraMapper.parse([
    page("service-principals-1.json", [
      { id: "sp-own", appId: "app-own", displayName: "svc-own", appOwnerOrganizationId: own, servicePrincipalType: "Application" },
      { id: "sp-vendor", appId: "app-vendor", displayName: "SaaS Sync", appOwnerOrganizationId: vendor, servicePrincipalType: "Application", verifiedPublisher: { verifiedPublisherId: "1234567", displayName: "Vendor Ltd" } },
    ]),
    page("applications-1.json", [{ id: "a-own", appId: "app-own", displayName: "svc-own", passwordCredentials: [], keyCredentials: [] }]),
  ], AS_OF);
  assert.deepEqual(ids.map((i) => [i.displayName, i.tags]), [["svc-own", undefined], ["SaaS Sync", ["third-party", `publisher:${vendor}`, "verified-publisher"]]]);
  const noApps = entraMapper.parse([page("service-principals-1.json", [{ id: "sp-vendor", appId: "app-vendor", displayName: "SaaS Sync", appOwnerOrganizationId: vendor, servicePrincipalType: "Application" }])], AS_OF);
  assert.equal(noApps[0].tags, undefined, "with no application page, whose tenant is home isn't known");
});
