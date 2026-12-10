import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { githubMapper, scopeAccess, validateInventory, type InputFile } from "../src/index.ts";

// Fictional org contoso. Planted: `ci-deployer` can administer every repo; `old-chatops` is
// suspended; a member's classic token with admin:org was authorised for SSO; an SSH key authorised
// in 2022 was never used; `argo-sync` is a write deploy key added by pat-leaver.
const DIR = new URL("./fixtures/github/", import.meta.url);
const files = (): InputFile[] => readdirSync(DIR).map((name) => ({ name, content: readFileSync(new URL(name, DIR), "utf8") }));

test("installations, fine-grained tokens, SSO credentials and deploy keys", () => {
  const ids = githubMapper.parse(files());
  assert.deepEqual(ids.map((i) => [i.id, i.kind, i.displayName, i.status]), [
    ["github:sso/3301", "api-key", "dana-owner: laptop-cli", "active"],
    ["github:sso/3302", "other", "dana-owner: old-build-box", "active"],
    ["github:deploy-key/infra-config/61", "other", "infra-config: argo-sync", "active"],
    ["github:deploy-key/infra-config/62", "other", "infra-config: mirror-readonly", "active"],
    ["github:installation/501", "oauth-app", "ci-deployer", "active"],
    ["github:installation/502", "oauth-app", "old-chatops", "disabled"],
    ["github:pat/7001", "api-key", "release-script", "active"],
  ]);
  const by = Object.fromEntries(ids.map((i) => [i.id, i]));
  assert.deepEqual(by["github:installation/501"].grants!.map((g) => [g.resource, g.permission, g.access]), [
    ["github:org/contoso", "contents:write", "write"], ["github:org/contoso", "administration:write", "write"], ["github:org/contoso", "metadata:read", "read"],
  ]);
  const pat = by["github:pat/7001"];
  assert.deepEqual([pat.owner, pat.lastUsedAt, pat.credentials![0].type], [{ name: "pat-leaver" }, "2026-10-30T12:00:00.000Z", "personal-access-token"]);
  assert.deepEqual(pat.grants!.map((g) => [g.resource, g.permission]), [
    ["github:org/contoso", "members:read"],
    ["github:repos/contoso/release-tools", "contents:write"], ["github:repos/contoso/release-tools", "metadata:read"],
    ["github:repos/contoso/website", "contents:write"], ["github:repos/contoso/website", "metadata:read"],
  ]);
  assert.deepEqual(by["github:sso/3301"].grants!.map((g) => [g.permission, g.access]), [["repo", "write"], ["admin:org", "admin"]]);
  assert.deepEqual([by["github:sso/3302"].lastUsedAt, by["github:sso/3302"].credentials![0].type], [null, "ssh-key"]);
  const argo = by["github:deploy-key/infra-config/61"];
  assert.deepEqual(argo.grants, [{ id: "repo/infra-config", resource: "github:repos/contoso/infra-config", permission: "contents:write", access: "write", lastUsedAt: "2026-11-03T08:00:00.000Z", usageKnown: true }]);
  assert.deepEqual([argo.owner, by["github:deploy-key/infra-config/62"].owner], [{ name: "pat-leaver" }, undefined]);
  const text = JSON.stringify(ids);
  assert.ok(!text.includes("FAKE1234") && !text.includes("ssh-ed25519"), "token_last_eight and public keys are never read");
  const doc = { schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities: ids };
  assert.equal(validateInventory(doc), null);
});

test("classic scopes are graded", () => {
  assert.deepEqual(["admin:org", "repo", "read:org", "write:packages", "workflow", "gist"].map(scopeAccess), ["admin", "write", "read", "write", "write", "other"]);
});

test("tokens without org.json, or a deploy-keys page without its repo, are refused", () => {
  const only = (name: string) => files().filter((f) => f.name === name);
  assert.throws(() => githubMapper.parse(only("personal-access-tokens-1.json")), /needs org\.json/);
  const keys = only("deploy-keys-infra-config.json")[0].content;
  assert.throws(() => githubMapper.parse([...only("org.json"), { name: "keys.json", content: keys }]), /deploy-keys-<repo>\.json/);
  assert.equal(githubMapper.accepts([]), true);
  assert.equal(githubMapper.accepts([{ id: 1 }]), false);
});

test("a deploy key on an archived repository is tagged target-archived", () => {
  const dir = new URL("./fixtures/github/", import.meta.url);
  const read = (name: string) => ({ name, content: readFileSync(new URL(name, dir), "utf8") });
  const archivedRepos = { name: "repositories.json", content: JSON.stringify([{ name: "infra-config", full_name: "contoso/infra-config", archived: true }]) };
  const keys = githubMapper.parse([read("org.json"), read("deploy-keys-infra-config.json"), archivedRepos]);
  assert.deepEqual(keys.map((k) => k.tags?.includes("target-archived")), [true, true]);
  const live = githubMapper.parse([read("org.json"), read("deploy-keys-infra-config.json"), read("repositories.json")]);
  assert.deepEqual(live.map((k) => k.tags?.includes("target-archived")), [false, false]);
});
