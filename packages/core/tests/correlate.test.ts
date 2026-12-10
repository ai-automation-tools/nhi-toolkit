import { strict as assert } from "node:assert";
import { test } from "node:test";
import { correlationKey, linkIdentities, type Identity } from "../src/index.ts";

const id = (id: string, platform: string, instance: string, keys: string[]): Identity =>
  ({ id, kind: "service-account", platform, displayName: id, status: "active", grants: [], correlationKeys: keys, source: { instance, connector: platform } });

test("keys have one exact form", () => {
  assert.equal(correlationKey("dn", " CN=Svc,DC=Contoso "), "dn:cn=svc,dc=contoso");
  assert.equal(correlationKey("sid", "s-1-5-21-1-2-3-1105"), "sid:S-1-5-21-1-2-3-1105");
  assert.equal(correlationKey("sid", "not-a-sid"), null);
  assert.equal(correlationKey("appid", "  "), null);
});

test("records sharing a key across sources are linked, by what the other source is", () => {
  const entra = id("azure-entra:sp/1", "azure-entra", "entra:contoso", ["appid:abc"]);
  const iga = id("identityiq:u/9", "identityiq", "scim:iiq", ["appid:abc"]);
  const pam = id("safeguard:account/101", "safeguard", "safeguard:prod", ["dn:cn=svc-sql", "pam:dir/svc-sql"]);
  const ad = id("ad:user/5", "ad", "csv:ad", ["dn:cn=svc-sql"]);
  const lone = id("ad:user/6", "ad", "csv:ad", ["dn:cn=other"]);
  const input = [entra, iga, pam, ad, lone];
  const out = linkIdentities(input);
  const links = Object.fromEntries(out.map((i) => [i.id, i.links ?? []]));
  assert.deepEqual(links["azure-entra:sp/1"], [{ rel: "governed-by", target: "identityiq:u/9" }]);
  assert.deepEqual(links["identityiq:u/9"], [{ rel: "same-as", target: "azure-entra:sp/1" }]);
  assert.deepEqual(links["ad:user/5"], [{ rel: "vaulted-by", target: "safeguard:account/101" }]);
  assert.deepEqual(links["safeguard:account/101"], [{ rel: "same-as", target: "ad:user/5" }]);
  assert.deepEqual(links["ad:user/6"], []);
  assert.equal(input[0].links, undefined, "the input is not changed");
});

test("records in one source are never linked to each other, and links aren't repeated", () => {
  const a = id("ad:user/1", "ad", "csv:ad", ["email:x@example.com"]);
  const b = id("ad:user/2", "ad", "csv:ad", ["email:x@example.com"]);
  assert.deepEqual(linkIdentities([a, b]).map((i) => i.links), [undefined, undefined]);
  const c = { ...id("okta:app/1", "okta", "okta:x", ["email:x@example.com", "upn:x@example.com"]), links: [{ rel: "same-as" as const, target: "ad:user/1" }] };
  const d = id("ad:user/1", "ad", "csv:ad", ["email:x@example.com", "upn:x@example.com"]);
  assert.deepEqual(linkIdentities([c, d])[0].links, [{ rel: "same-as", target: "ad:user/1" }]);
});
