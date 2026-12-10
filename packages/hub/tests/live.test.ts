import { strict as assert } from "node:assert";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { oktaMapper, validateInventory } from "@nhi-toolkit/core";
import type { Connector } from "../src/connectors.ts";
import { loadInstanceConfig, pullSnapshot } from "../src/live.ts";
import { main } from "../src/main.ts";
import { recordingFetch } from "./recording.ts";

const NOW = new Date("2026-12-10T00:00:00Z");
const CLIENTS = [{ client_id: "0oaFAKE1", client_name: "fake-svc", application_type: "service" }];

// A stand-in connector: pulls one Okta clients page with a bearer token from the config's reference.
const fake: Connector = {
  id: "okta", mapper: oktaMapper, usage: "per-grant",
  live: {
    policy: (config) => {
      if (typeof config.domain !== "string") throw new Error("domain");
      return { hosts: [config.domain], denyPaths: [/\/credentials\/secrets/] };
    },
    async pull(client, config, secret) {
      const token = await secret(String(config.token));
      const page = await client.get(`https://${config.domain}/oauth2/v1/clients?limit=200`, { Authorization: `SSWS ${token}` });
      return [{ name: "clients.json", content: JSON.stringify(page) }];
    },
  },
};

test("a live pull goes through the read-only client, the secret reference and the same mapper", async () => {
  const rec = recordingFetch({ "GET https://fake.okta.example/oauth2/v1/clients?limit=200": CLIENTS });
  const { doc, calls } = await pullSnapshot("okta:fake", { domain: "fake.okta.example", token: "env:NHI_OKTA" }, NOW, {
    connectors: { okta: fake }, fetch: rec.fetch, env: { NHI_OKTA: "tok-value" },
  });
  assert.deepEqual(rec.unexpected, []);
  assert.equal(calls, 1);
  assert.equal(rec.seen[0].headers.authorization, "SSWS tok-value");
  assert.equal(validateInventory(doc), null);
  assert.deepEqual(doc.syncs!.map((s) => [s.mode, s.complete]), [["live", true]]);
  assert.deepEqual(doc.identities.map((i) => i.id), ["okta:app/0oaFAKE1"]);
  assert.doesNotMatch(JSON.stringify(doc), /tok-value/);
});

test("the config lives in $NHI_HOME/config.json and may hold references only", () => {
  const home = mkdtempSync(join(tmpdir(), "nhi-live-"));
  assert.throws(() => loadInstanceConfig(home, "okta:fake"), /no .*config\.json; add "okta:fake"/);
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, "config.json"), JSON.stringify({ instances: { "okta:fake": { domain: "d", token: "plain" } } }));
  assert.throws(() => loadInstanceConfig(home, "okta:fake"), /token must be env:NAME or cmd:<command>/);
  writeFileSync(join(home, "config.json"), JSON.stringify({ instances: { "okta:fake": { domain: "d", token: "env:X" } } }));
  assert.deepEqual(loadInstanceConfig(home, "okta:fake"), { domain: "d", token: "env:X" });
  assert.throws(() => loadInstanceConfig(home, "okta:other"), /has no instance "okta:other"/);
});

test("nhi sync without --from pulls live, and says when a connector reads files only", async () => {
  const home = mkdtempSync(join(tmpdir(), "nhi-live-"));
  writeFileSync(join(home, "config.json"), JSON.stringify({ instances: { "okta:fake": { domain: "fake.okta.example", token: "env:NHI_OKTA" }, "csv:x": {} } }));
  const out: string[] = [];
  const err: string[] = [];
  const { log, error } = console;
  console.log = (...a: unknown[]) => void out.push(a.join(" "));
  console.error = (...a: unknown[]) => void err.push(a.join(" "));
  try {
    const rec = recordingFetch({ "GET https://fake.okta.example/oauth2/v1/clients?limit=200": CLIENTS });
    const env = { NHI_HOME: home, NHI_OKTA: "tok" };
    assert.equal(await main(["sync", "okta:fake"], NOW, env, { connectors: { okta: fake }, fetch: rec.fetch }), 0);
    assert.match(out[0], /^okta:fake: 1 identities, 0 grants, 0 credentials \(live, 1 reads\)$/);
    assert.equal(await main(["sync", "csv:x"], NOW, env), 2);
    assert.match(err.at(-1)!, /the csv connector reads files only so far; pass --from <folder>/);
    assert.equal(await main(["sync", "okta:fake"], NOW, { NHI_HOME: home }, { connectors: { okta: fake }, fetch: rec.fetch }), 2);
    assert.match(err.at(-1)!, /environment variable NHI_OKTA is not set/);
  } finally {
    Object.assign(console, { log, error });
  }
});
