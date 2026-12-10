import { strict as assert } from "node:assert";
import { test } from "node:test";
import { oktaMapper, validateInventory } from "../src/index.ts";

// Fictional Okta pages: one service app, and two API service integrations, one of which is that
// same app (matched by its client link), so it must be tagged, not listed twice.
const client = { client_id: "0oa1fakesvc000001", client_name: "Log shipper", application_type: "service" };
const integrations = [
  { id: "0oa1fakeint000001", type: "acme_siem", name: "Acme SIEM", createdAt: "2026-03-01T00:00:00.000Z", createdBy: "00u1fakeadmin0001",
    grantedScopes: ["okta.logs.read", "okta.users.manage"], _links: { client: { href: "https://example-org.okta.example/oauth2/v1/clients/0oa1fakeint000001" } } },
  { id: "0oa1fakeint000002", type: "log_shipper", name: "Log Shipper Cloud", createdAt: "2026-04-01T00:00:00.000Z", createdBy: "00u1fakeadmin0001",
    grantedScopes: ["okta.logs.read"], _links: { client: { href: "https://example-org.okta.example/oauth2/v1/clients/0oa1fakesvc000001" } } },
];
const files = (extra: object[] = integrations) => [
  { name: "clients-1.json", content: JSON.stringify([client]) },
  { name: "api-services-1.json", content: JSON.stringify(extra) },
];

test("an API service integration becomes a third-party app with its granted scopes, unless it is a listed service app", () => {
  const ids = oktaMapper.parse(files(), new Date("2026-11-05T00:00:00Z"));
  assert.deepEqual(ids.map((i) => [i.id, i.tags]), [
    ["okta:app/0oa1fakesvc000001", ["third-party", "integration:log_shipper", "publisher:Log Shipper Cloud"]],
    ["okta:app/0oa1fakeint000001", ["third-party", "integration:acme_siem", "publisher:Acme SIEM"]],
  ]);
  const siem = ids[1];
  assert.deepEqual(siem.grants!.map((g) => [g.permission, g.access]), [["okta.logs.read", "read"], ["okta.users.manage", "write"]]);
  assert.deepEqual([siem.owner, siem.createdAt, siem.usageLevel], [{ name: "00u1fakeadmin0001" }, "2026-03-01T00:00:00.000Z", "none"]);
  assert.equal(validateInventory({ schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities: ids }), null);
});

test("an integration page holding a client secret is refused", () => {
  assert.throws(() => oktaMapper.parse(files([{ ...integrations[0], clientSecret: "fake" }])), /client secret/);
});
