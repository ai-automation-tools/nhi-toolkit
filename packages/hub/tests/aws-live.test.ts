import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { awsMapper, type InputFile } from "@nhi-toolkit/core";
import { makeAwsLive, readOnlyIam, type AwsCredentials, type AwsSendFactory } from "../src/aws-live.ts";
import { HttpError, ReadOnlyClient } from "../src/http.ts";
import { pullSnapshot } from "../src/live.ts";
import { CONNECTORS } from "../src/connectors.ts";

// Contract test (ADR-002): the live AWS pull against a fake SDK send that answers with core's
// fictional IAM pages. Any other read fails it, and the snapshot must match what file mode builds.
const DIR = new URL("../../core/tests/fixtures/aws-iam/", import.meta.url);
const page = (name: string) => ({ ...JSON.parse(readFileSync(new URL(name, DIR), "utf8")), $metadata: { httpStatusCode: 200, requestId: "fake" } });
const NOW = new Date("2026-11-05T00:00:00Z");
const SECRET = "fake-secret-access-key-value";

function fake() {
  const calls: string[] = [];
  const got: { config?: unknown; credentials?: AwsCredentials } = {};
  const factory: AwsSendFactory = async (config, credentials) => {
    Object.assign(got, { config, credentials });
    return async (command, input) => {
      calls.push(`${command} ${JSON.stringify(input)}`);
      if (command === "GetAccountAuthorizationDetails") return page(input.Marker === "FAKEMARKER2" ? "authorization-details-2.json" : "authorization-details-1.json");
      const n = { "ci-deploy": 1, "old-backup-role": 2 }[input.RoleName as string];
      if (!n) throw new Error(`unexpected GetRole ${String(input.RoleName)}`);
      return page(`role-${n}.json`);
    };
  };
  return { factory, calls, got };
}
const pull = (factory: AwsSendFactory, config: Record<string, unknown>) =>
  pullSnapshot("aws:prod", config, NOW, { connectors: { aws: { ...CONNECTORS.aws, live: makeAwsLive(factory) } }, env: { NHI_AWS_KEY_ID: "AKIDFAKE", NHI_AWS_SECRET: SECRET } });

test("the live pull pages authorization details, reads each role's last use, and builds what file mode builds", async () => {
  const f = fake();
  const { doc, calls } = await pull(f.factory, { profile: "audit" });
  const filter = '"Filter":["Role","LocalManagedPolicy","AWSManagedPolicy","User","Group"],"MaxItems":1000';
  assert.deepEqual(f.calls, [
    `GetAccountAuthorizationDetails {${filter}}`,
    `GetAccountAuthorizationDetails {${filter},"Marker":"FAKEMARKER2"}`,
    'GetRole {"RoleName":"ci-deploy"}',
    'GetRole {"RoleName":"old-backup-role"}',
  ], "no GetRole for the service-linked role");
  assert.equal(calls, 0, "the fetch client made no call");
  assert.equal(f.got.credentials, undefined, "a profile leaves credentials to the SDK");

  const files: InputFile[] = readdirSync(DIR).map((name) => ({ name, content: readFileSync(new URL(name, DIR), "utf8") }));
  const strip = (ids: { id: string; lastUsedAt?: unknown; grants?: { id: string; access?: string }[] }[]) =>
    ids.map((i) => [i.id, i.lastUsedAt, i.grants!.map((g) => [g.id, g.access])]);
  assert.deepEqual(strip(doc.identities), strip(awsMapper.parse(files)));
  assert.deepEqual(doc.syncs!.map((s) => [s.mode, s.complete]), [["live", true]]);
});

test("the pages keep no SDK metadata, and key references are resolved for the SDK only", async () => {
  const f = fake();
  const live = makeAwsLive(f.factory);
  const config = { accessKeyId: "env:NHI_AWS_KEY_ID", secretAccessKey: "env:NHI_AWS_SECRET" };
  const pages = await live.pull(new ReadOnlyClient(live.policy(config)), config, async (ref) => ({ "env:NHI_AWS_KEY_ID": "AKIDFAKE", "env:NHI_AWS_SECRET": SECRET })[ref]!, () => {}, NOW);
  assert.deepEqual(pages.map((p) => p.name), ["authorization-details-1.json", "authorization-details-2.json", "role-1.json", "role-2.json", "console-users.json"]);
  assert.ok(pages.every((p) => !p.content.includes("$metadata")));
  assert.deepEqual(f.got.credentials, { accessKeyId: "AKIDFAKE", secretAccessKey: SECRET });
  const { doc } = await pull(fake().factory, config);
  assert.ok(!JSON.stringify(doc).includes(SECRET));
});

test("the fetch client may reach no host; config names and key pairs are checked", async () => {
  const live = makeAwsLive(fake().factory);
  const c = new ReadOnlyClient(live.policy({}), { fetch: async () => Response.json({}) });
  await assert.rejects(c.get("https://iam.amazonaws.com/"), (e) => e instanceof HttpError && /host not allowed/.test(e.message));
  assert.throws(() => live.policy({ profile: "a b" }), /profile must be a name/);
  assert.throws(() => live.policy({ accessKeyId: "env:X" }), /go together/);
});

test("the IAM client refuses every command but the listed reads, before any request is built", async () => {
  const { CreateUserCommand, GenerateCredentialReportCommand, GetRoleCommand } = await import("@aws-sdk/client-iam");
  let handled = 0;
  const client = await readOnlyIam({ region: "us-east-1" }, { accessKeyId: "AKIDFAKE", secretAccessKey: SECRET }, {
    maxAttempts: 1,
    requestHandler: { handle: async () => { handled++; throw new Error("stub: no network"); } },
  });
  await assert.rejects(client.send(new CreateUserCommand({ UserName: "x" })), /refused CreateUser: not a listed read/);
  await assert.rejects(client.send(new GenerateCredentialReportCommand({})), /refused GenerateCredentialReport: not a listed read/);
  assert.equal(handled, 0);
  await assert.rejects(client.send(new GetRoleCommand({ RoleName: "r" })), /stub: no network/);
  assert.equal(handled, 1, "a listed read reaches the handler");
});

const UDIR = new URL("../../core/tests/fixtures/aws-iam-users/", import.meta.url);
const upage = (name: string) => JSON.parse(readFileSync(new URL(name, UDIR), "utf8"));

test("users: a console password marks a person; the rest get their access keys and each active key's last use", async () => {
  const calls: string[] = [];
  const keys = [...upage("access-keys-1.json").AccessKeyMetadata, ...upage("access-keys-2.json").AccessKeyMetadata];
  const used = upage("access-key-last-used.json") as { AccessKeyId: string; AccessKeyLastUsed: unknown }[];
  const factory: AwsSendFactory = async () => async (command, input) => {
    calls.push(`${command} ${JSON.stringify(input)}`);
    if (command === "GetAccountAuthorizationDetails") return upage("authorization-details-1.json");
    if (command === "GetLoginProfile") return input.UserName === "dana" ? { LoginProfile: { UserName: "dana", CreateDate: "2021-01-01T00:00:00Z" } } : {};
    if (command === "ListAccessKeys") return { AccessKeyMetadata: keys.filter((k) => k.UserName === input.UserName), IsTruncated: false };
    if (command === "GetAccessKeyLastUsed") return { UserName: "x", AccessKeyLastUsed: used.find((u) => u.AccessKeyId === input.AccessKeyId)!.AccessKeyLastUsed };
    throw new Error(`unexpected ${command}`);
  };
  const { doc } = await pull(factory, { profile: "audit" });
  assert.ok(!calls.some((c) => c.includes("ListAccessKeys") && c.includes("dana")), "a person's keys aren't listed");
  assert.deepEqual(calls.filter((c) => c.startsWith("GetAccessKeyLastUsed")), ['GetAccessKeyLastUsed {"AccessKeyId":"AKIAFAKEKEY000000001"}', 'GetAccessKeyLastUsed {"AccessKeyId":"AKIAFAKEKEY000000003"}'], "inactive keys aren't looked up");
  const files: InputFile[] = readdirSync(UDIR).map((name) => ({ name, content: readFileSync(new URL(name, UDIR), "utf8") }));
  const strip = (ids: { id: string; lastUsedAt?: unknown; credentials?: unknown; grants?: { id: string }[] }[]) => ids.map((i) => [i.id, i.lastUsedAt, i.credentials, i.grants!.map((g) => g.id)]);
  assert.deepEqual(strip(doc.identities), strip(awsMapper.parse(files)));

  calls.length = 0;
  await pull(factory, { profile: "audit", users: false });
  assert.ok(calls.every((c) => !/GetLoginProfile|ListAccessKeys/.test(c)) && !calls[0].includes("User"), "users: false reads roles only");
});
