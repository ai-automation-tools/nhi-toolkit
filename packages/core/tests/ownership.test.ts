import { strict as assert } from "node:assert";
import { test } from "node:test";
import { checkPrecedence, linkIdentities, resolveOwners, type Identity } from "../src/index.ts";

const rec = (id: string, platform: string, keys: string[], owner?: Identity["owner"]): Identity => ({
  id, kind: "service-account", platform, displayName: id, status: "active", grants: [], correlationKeys: keys,
  source: { instance: `${platform}:x`, connector: platform }, ...(owner !== undefined && { owner }),
});

const estate = () => linkIdentities([
  rec("azure-entra:sp/1", "azure-entra", ["appid:a"], { name: "Dev Team", email: "dev@example.com" }),
  rec("identityiq:u/1", "identityiq", ["appid:a"], { name: "Pat Leaver", email: "pat@example.com" }),
  rec("azure-entra:sp/2", "azure-entra", ["appid:b"]),
  rec("identityiq:u/2", "identityiq", ["appid:b"], { name: "Sam", email: "SAM@example.com" }),
  rec("aws:role/3", "aws", [], null),
]);

test("the IGA's owner wins by default, recorded in provenance; the input is untouched", () => {
  const input = estate();
  const { identities } = resolveOwners(input);
  const by = Object.fromEntries(identities.map((i) => [i.id, i]));
  assert.equal(by["azure-entra:sp/1"].owner!.email, "pat@example.com");
  assert.deepEqual(by["azure-entra:sp/1"].provenance, [{ field: "owner", source: "identityiq:x" }]);
  assert.equal(by["azure-entra:sp/2"].owner!.name, "Sam", "an unknown owner is filled from a linked source");
  assert.equal(by["aws:role/3"].owner, null, "an unlinked record keeps its own owner state");
  assert.equal(input[0].owner!.email, "dev@example.com");
});

test("sources naming different people are a conflict; the same person in another case is not", () => {
  const { conflicts } = resolveOwners(estate());
  assert.deepEqual(conflicts, [{
    identities: ["azure-entra:sp/1", "identityiq:u/1"],
    claims: [
      { identityId: "identityiq:u/1", source: "identityiq:x", owner: { name: "Pat Leaver", email: "pat@example.com" } },
      { identityId: "azure-entra:sp/1", source: "azure-entra:x", owner: { name: "Dev Team", email: "dev@example.com" } },
    ],
  }]);
});

test("precedence is configurable and checked", () => {
  const { identities } = resolveOwners(estate(), ["directory", "iga"]);
  assert.equal(identities.find((i) => i.id === "azure-entra:sp/1")!.owner!.email, "dev@example.com");
  assert.deepEqual(checkPrecedence(["pam", "iga"]), ["pam", "iga"]);
  assert.throws(() => checkPrecedence(["iga", "iga"]), /each once/);
  assert.throws(() => checkPrecedence(["hr"]), /some of iga, pam, directory/);
});
