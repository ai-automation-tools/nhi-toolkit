// AWS IAM, live: the role inventory (GetAccountAuthorizationDetails: roles, their policies and the
// policy documents) and each role's last use (GetRole's RoleLastUsed), through the AWS SDK, which
// signs requests itself (no hand-rolled SigV4). The hub's fetch client is given no host, so this
// connector can't reach the network any other way; an SDK middleware refuses every IAM command
// but the two reads before a request is built. Never GenerateCredentialReport: it overwrites the
// account's stored report. Built from AWS's public IAM API reference and fictional pages;
// doc-built until run against an account its user owns.
//
// Config: { "profile": "audit" }                  (a profile in ~/.aws, SSO included)
//     or: { }                                     (the SDK's default chain: env, profile, instance role)
//     or: { "accessKeyId": "env:…", "secretAccessKey": "env:…", "sessionToken": "env:…" }
// plus "region" for another partition (default us-east-1; IAM is global within a partition).
// Least privilege: the AWS managed SecurityAudit policy, or iam:GetAccountAuthorizationDetails
// and iam:GetRole.
// ponytail: AWS managed policies come in full through the AWSManagedPolicy filter; GetPolicyVersion
// per attached ARN is the upgrade if that stream gets too big.
import { InventoryError, type InputFile } from "@nhi-toolkit/core";
import type { HttpPolicy } from "./http.ts";
import type { InstanceConfig, LiveSource } from "./live.ts";

export const READS = new Set(["GetAccountAuthorizationDetails", "GetRole"]);
const MAX_PAGES = 1000;

export type AwsRead = "GetAccountAuthorizationDetails" | "GetRole";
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

/** Sends the two reads through the SDK; an AWS error is reported by its name only. */
export const sdkSend: AwsSendFactory = async (config, credentials) => {
  const client = await readOnlyIam(config, credentials);
  const { GetAccountAuthorizationDetailsCommand, GetRoleCommand } = await import("@aws-sdk/client-iam");
  return async (command, input) => {
    try {
      const out = command === "GetRole"
        ? await client.send(new GetRoleCommand(input as { RoleName: string }))
        : await client.send(new GetAccountAuthorizationDetailsCommand(input));
      return out as unknown as Record<string, unknown>;
    } catch (e) {
      if (e instanceof InventoryError) throw e;
      throw new InventoryError(`aws ${command} failed: ${(e as Error).name}`);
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
      let marker: string | undefined;
      do {
        if (pages.length === MAX_PAGES) throw new InventoryError(`authorization details: more than ${MAX_PAGES} pages`);
        const out = await send("GetAccountAuthorizationDetails", { Filter: ["Role", "LocalManagedPolicy", "AWSManagedPolicy"], MaxItems: 1000, ...(marker && { Marker: marker }) });
        const lists = ["RoleDetailList", "Policies"].some((k) => Array.isArray(out[k]) && (out[k] as unknown[]).length);
        if (lists) pages.push(page(`authorization-details-${pages.length + 1}.json`, out));
        for (const r of (out.RoleDetailList ?? []) as { RoleName?: unknown; Path?: unknown }[]) {
          if (!String(r.Path ?? "").startsWith("/aws-service-role/")) roles.push(String(r.RoleName));
        }
        marker = out.IsTruncated === true && typeof out.Marker === "string" ? out.Marker : undefined;
      } while (marker);
      for (const [i, name] of roles.entries()) pages.push(page(`role-${i + 1}.json`, await send("GetRole", { RoleName: name })));
      return pages;
    },
  };
}

export const awsLive = makeAwsLive();
