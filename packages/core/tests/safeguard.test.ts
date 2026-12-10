import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { safeguardMapper, validateInventory, type InputFile } from "../src/index.ts";

// Fictional Safeguard pages. Planted: `old-ftp-sync` is an enabled A2A registration still able to
// retrieve `ftp-01/ftpsync`, an account disabled in the vault.
const DIR = new URL("./fixtures/safeguard/", import.meta.url);
const files = (): InputFile[] =>
  readdirSync(DIR).filter((n) => n !== "exported-at.json").map((name) => ({ name, content: readFileSync(new URL(name, DIR), "utf8") }));
const doc = (identities: unknown[]) => ({ schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities });

test("every page is one the mapper reads, and nothing else is", () => {
  for (const f of files()) assert.equal(safeguardMapper.accepts(JSON.parse(f.content)), true, f.name);
  assert.equal(safeguardMapper.accepts({ value: [] }), false);
  assert.equal(safeguardMapper.accepts([{ Id: 1 }]), false);
});

test("vaulted accounts carry exact keys; registrations are workloads that retrieve them", () => {
  const ids = safeguardMapper.parse(files());
  assert.equal(validateInventory(doc(ids)), null);
  const by = Object.fromEntries(ids.map((i) => [i.id, i]));
  const sql = by["safeguard:account/101"];
  assert.equal(sql.kind, "service-account");
  assert.equal(sql.displayName, "contoso.example\\svc-sql");
  assert.deepEqual(sql.correlationKeys, ["pam:contoso.example/svc-sql", "dn:cn=svc-sql,ou=service accounts,dc=contoso,dc=example", "sid:S-1-5-21-1000-2000-3000-1105"]);
  assert.deepEqual(sql.links, [{ rel: "used-by", target: "safeguard:a2a/7" }]);
  assert.deepEqual(sql.credentials, [{ id: "password/101", type: "password", location: "vault", managedBy: "safeguard", rotatedAt: "2026-10-01T02:00:00.000Z" }]);
  assert.equal(by["safeguard:account/102"].kind, "privileged-account");
  assert.deepEqual(by["safeguard:account/102"].credentials!.map((c) => c.type), ["password", "ssh-key"]);
  assert.equal(by["safeguard:account/102"].owner, undefined, "Safeguard keeps no owner: unknown, not none");

  const ftp = by["safeguard:a2a/8"];
  assert.deepEqual([ftp.kind, ftp.status], ["workload", "active"]);
  assert.deepEqual(ftp.grants!.map((g) => [g.resource, g.access, g.usageKnown]), [["pam:ftp-01/ftpsync", "admin", false]]);
  assert.equal(by["safeguard:account/103"].status, "disabled");
  assert.deepEqual(by["safeguard:a2a/7"].credentials, [{ id: "certificate-user/31", type: "certificate", location: "platform" }]);
});

test("a RetrievableAccounts page holding an ApiKey is refused, without echoing it", () => {
  const leaked = `fake-${"k".repeat(30)}`;
  const page = { name: "retrievable-accounts-7-1.json", content: JSON.stringify([{ AccountId: 101, AccountName: "svc-sql", ApiKey: leaked }]) };
  assert.throws(() => safeguardMapper.parse([...files().filter((f) => f.name !== page.name), page]),
    (e: Error) => /retrievable-accounts-7-1\.json: holds an ApiKey/.test(e.message) && !e.message.includes(leaked));
});
