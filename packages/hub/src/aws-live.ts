// AWS IAM, live: the role and user inventory (GetAccountAuthorizationDetails: roles, users, groups,
// their policies and the policy documents), each role's last use (GetRole's RoleLastUsed), and for
// each user whether it has a console password (GetLoginProfile; none means non-human), its access
// keys (ListAccessKeys) and each active key's last use (GetAccessKeyLastUsed), through the AWS SDK, which
// signs requests itself (no hand-rolled SigV4). The hub's fetch client is given no host, so this
// connector can't reach the network any other way; an SDK middleware refuses every IAM command
// but these reads before a request is built. Never GenerateCredentialReport: it overwrites the
// account's stored report. Built from AWS's public IAM API reference and fictional pages;
// doc-built until run against an account its user owns.
//
// Config: { "profile": "audit" }                  (a profile in ~/.aws, SSO included)
//     or: { }                                     (the SDK's default chain: env, profile, instance role)
//     or: { "accessKeyId": "env:…", "secretAccessKey": "env:…", "sessionToken": "env:…" }
// plus "region" for another partition (default us-east-1; IAM is global within a partition).
// Least privilege: the AWS managed SecurityAudit policy, or iam:GetAccountAuthorizationDetails,
// iam:GetRole, iam:GetLoginProfile, iam:ListAccessKeys and iam:GetAccessKeyLastUsed. Set
// "users": false to read roles only.
// ponytail: AWS managed policies come in full through the AWSManagedPolicy filter; GetPolicyVersion
// per attached ARN is the upgrade if that stream gets too big.
import { InventoryError, type InputFile } from "@nhi-toolkit/core";
import type { HttpPolicy } from "./http.ts";
import type { InstanceConfig, LiveSource } from "./live.ts";

export const READS = new Set(["GetAccountAuthorizationDetails", "GetRole", "GetLoginProfile", "ListAccessKeys", "GetAccessKeyLastUsed"]);
const MAX_PAGES = 1000;
const FILTER = ["Role", "LocalManagedPolicy", "AWSManagedPolicy"];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export type AwsRead = "GetAccountAuthorizationDetails" | "GetRole" | "GetLoginProfile" | "ListAccessKeys" | "GetAccessKeyLastUsed";
export type AwsSend = (command: AwsRead, input: Record<string, unknown>) => Promise<Record<string, unknown>>;
export interface AwsCredentials { accessKeyId: string; secretAccessKey: string; sessionToken?: string }
export type AwsSendFactory = (config: InstanceConfig, credentials?: AwsCredentials) => Promise<AwsSend>;

const str = (config: InstanceConfig, key: string) => {
  const v = config[key];
  if (v !== undefined && (typeof v !== "string" || !/^[A-Za-z0-9._@+=,-]+$/.test(v))) throw new InventoryError(`aws config: ${key} must be a name`);
  return v as string | undefined;
};

/** An IAMClient that refuses every command but the listed reads, before a request is built. */
export async function readOnlyIam(config: InstanceConfig, credentials?: AwsCredentials, extra: Record<string, unknown> = {}) {
  const { IAMClient } = await import("@aws-sdk/client-iam");
  const profile = str(config, "profile");
  const client = new IAMClient({ region: str(config, "region") ?? "us-east-1", maxAttempts: 5, ...(profile && { profile }), ...(credentials && { credentials }), ...extra });
  client.middlewareStack.add((next, context) => async (args) => {
    const name = String(context.commandName ?? "").replace(/Command$/, "");
    if (!READS.has(name)) throw new InventoryError(`refused ${name || "an IAM call"}: not a listed read`);
    return next(args);
  }, { step: "initialize", name: "nhiReadOnly", priority: "high" });
  return client;
}

/**
 * Sends the reads through the SDK; an AWS error is reported by its name only. GetLoginProfile
 * answers {} for a user with no console password (IAM's NoSuchEntity).
 */
export const sdkSend: AwsSendFactory = async (config, credentials) => {
  const client = await readOnlyIam(config, credentials);
  const iam = (await import("@aws-sdk/client-iam")) as unknown as Record<string, new (input: unknown) => Parameters<typeof client.send>[0]>;
  return async (command, input) => {
    try {
      return (await client.send(new iam[`${command}Command`](input))) as unknown as Record<string, unknown>;
    } catch (e) {
      if (e instanceof InventoryError) throw e;
      const name = (e as Error).name;
      if (command === "GetLoginProfile" && /^NoSuchEntity/.test(name)) return {};
      throw new InventoryError(`aws ${command} failed: ${name}`);
    }
  };
};

/** The response as a page: SDK metadata dropped, dates as ISO strings. */
const page = (name: string, out: Record<string, unknown>): InputFile =>
  ({ name, content: JSON.stringify(out, (k, v: unknown) => (k === "$metadata" ? undefined : v)) });

export function makeAwsLive(factory: AwsSendFactory = sdkSend): LiveSource {
  return {
    policy(config): HttpPolicy {
      str(config, "profile");
      str(config, "region");
      if ((config.accessKeyId === undefined) !== (config.secretAccessKey === undefined)) {
        throw new InventoryError("aws config: accessKeyId and secretAccessKey go together");
      }
      // The SDK makes every call; the fetch client may reach nothing.
      return { hosts: [], denyPaths: [] };
    },

    async pull(_client, config, secret) {
      const credentials = config.accessKeyId === undefined ? undefined : {
        accessKeyId: await secret(String(config.accessKeyId)),
        secretAccessKey: await secret(String(config.secretAccessKey)),
        ...(config.sessionToken !== undefined && { sessionToken: await secret(String(config.sessionToken)) }),
      };
      const send = await factory(config, credentials);
      const pages: InputFile[] = [];
      const roles: string[] = [];
      const users = config.users !== false;
      const userNames: string[] = [];
      let marker: string | undefined;
      do {
        if (pages.length === MAX_PAGES) throw new InventoryError(`authorization details: more than ${MAX_PAGES} pages`);
        const out = await send("GetAccountAuthorizationDetails", { Filter: [...FILTER, ...(users ? ["User", "Group"] : [])], MaxItems: 1000, ...(marker && { Marker: marker }) });
        for (const u of (out.UserDetailList ?? []) as { UserName?: unknown }[]) userNames.push(String(u.UserName));
        const lists = ["RoleDetailList", "Policies", "UserDetailList", "GroupDetailList"].some((k) => Array.isArray(out[k]) && (out[k] as unknown[]).length);
        if (lists) pages.push(page(`authorization-details-${pages.length + 1}.json`, out));
        for (const r of (out.RoleDetailList ?? []) as { RoleName?: unknown; Path?: unknown }[]) {
          if (!String(r.Path ?? "").startsWith("/aws-service-role/")) roles.push(String(r.RoleName));
        }
        marker = out.IsTruncated === true && typeof out.Marker === "string" ? out.Marker : undefined;
      } while (marker);
      for (const [i, name] of roles.entries()) pages.push(page(`role-${i + 1}.json`, await send("GetRole", { RoleName: name })));
      if (!users) return pages;
      // Who has a console password: a person. Only the user names are kept.
      const people: string[] = [];
      const lastUsed: Record<string, unknown>[] = [];
      for (const [i, name] of userNames.entries()) {
        if (isObj((await send("GetLoginProfile", { UserName: name })).LoginProfile)) { people.push(name); continue; }
        const keys: Record<string, unknown>[] = [];
        let m: string | undefined;
        do {
          const out = await send("ListAccessKeys", { UserName: name, MaxItems: 100, ...(m && { Marker: m }) });
          keys.push(...((out.AccessKeyMetadata ?? []) as Record<string, unknown>[]));
          m = out.IsTruncated === true && typeof out.Marker === "string" ? out.Marker : undefined;
        } while (m);
        if (keys.length) pages.push(page(`access-keys-${i + 1}.json`, { AccessKeyMetadata: keys }));
        for (const k of keys.filter((k) => k.Status === "Active")) {
          const out = await send("GetAccessKeyLastUsed", { AccessKeyId: k.AccessKeyId });
          lastUsed.push({ UserName: name, AccessKeyId: k.AccessKeyId, AccessKeyLastUsed: out.AccessKeyLastUsed ?? {} });
        }
      }
      pages.push(page("console-users.json", { ConsoleUsers: people }));
      if (lastUsed.length) pages.push(page("access-key-last-used.json", lastUsed as unknown as Record<string, unknown>));
      return pages;
    },
  };
}

export const awsLive = makeAwsLive();
