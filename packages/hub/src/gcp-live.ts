// Google Cloud, live: the pages core's gcp mapper reads, pulled read-only for each project the
// instance names. Built from Google's public IAM, Resource Manager and Policy Intelligence docs
// (read 2026-12-10) with fictional fixtures; doc-built until run against a project its user owns.
//
// Config: { "projects": ["contoso-prod"], "accessToken": "cmd:gcloud auth print-access-token" }
// The token is any OAuth access token for an identity holding, on each project,
// iam.serviceAccounts.list, iam.serviceAccountKeys.list and resourcemanager.projects.getIamPolicy
// (Security Reviewer, roles/iam.securityReviewer, has them), and for last use Activity Analysis
// Viewer (roles/policyanalyzer.activityAnalysisViewer) with the Policy Analyzer API enabled.
// Without the last two the sync goes on with a note. No key file is ever read: the token comes
// from a command, usually gcloud.
// Optional "scope": "organizations/<n>" or "folders/<n>" also reads, through Cloud Asset
// searchAllIamPolicies (cloudasset.assets.searchAllIamPolicies on that scope, in Security Reviewer
// too), every role granted to a service account on the organisation, folders and single resources
// under it; only service-account members are kept. Without the permission it goes on with a note.
import { InventoryError, type InputFile } from "@nhi-toolkit/core";
import { optional, type HttpPolicy, type ReadOnlyClient } from "./http.ts";
import type { InstanceConfig, LiveSource } from "./live.ts";

const IAM = "https://iam.googleapis.com/v1";
const CRM = "https://cloudresourcemanager.googleapis.com/v1";
const PA = "https://policyanalyzer.googleapis.com/v1";
const CA = "https://cloudasset.googleapis.com/v1";
const SCOPE = /^(organizations|folders)\/\d+$/;
const MAX_PAGES = 1000;
const PROJECT = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const EMAIL = /^[a-z0-9-]+@[a-z0-9.-]+$/;
export const ACTIVITY_TYPES = ["serviceAccountLastAuthentication", "serviceAccountKeyLastAuthentication"] as const;

export const policyUrl = (project: string) => `${CRM}/projects/${project}:getIamPolicy`;

function projects(config: InstanceConfig): string[] {
  const p = config.projects;
  if (!Array.isArray(p) || p.length === 0 || !p.every((x) => typeof x === "string" && PROJECT.test(x))) {
    throw new InventoryError("gcp config: projects (a list of project ids) is required");
  }
  return p as string[];
}

type Doc = Record<string, unknown>;

/** Every page at `url`, following nextPageToken. */
async function pages(client: ReadOnlyClient, url: string, h: Record<string, string>): Promise<Doc[]> {
  const out: Doc[] = [];
  let token = "";
  for (let n = 1; ; n++) {
    if (n > MAX_PAGES) throw new InventoryError(`gcp: more than ${MAX_PAGES} pages`);
    const doc = (await client.get(token ? `${url}${url.includes("?") ? "&" : "?"}pageToken=${encodeURIComponent(token)}` : url, h)) as Doc;
    out.push(doc);
    const next = typeof doc?.nextPageToken === "string" ? doc.nextPageToken : "";
    if (!next) return out;
    if (next === token) throw new InventoryError("gcp: a nextPageToken that doesn't move");
    token = next;
  }
}

/** A page worth keeping: one with a non-empty list under `key`, without its token. */
const kept = (name: string, doc: Doc, key: string): InputFile[] =>
  Array.isArray(doc[key]) && (doc[key] as unknown[]).length ? [{ name, content: JSON.stringify({ [key]: doc[key] }) }] : [];

export const gcpLive: LiveSource = {
  policy(config): HttpPolicy {
    const ps = projects(config);
    if (config.accessToken === undefined) throw new InventoryError("gcp config: accessToken (e.g. \"cmd:gcloud auth print-access-token\") is required");
    if (config.scope !== undefined && !(typeof config.scope === "string" && SCOPE.test(config.scope))) throw new InventoryError("gcp config: scope is organizations/<number> or folders/<number>");
    return {
      hosts: ["iam.googleapis.com", "cloudresourcemanager.googleapis.com", "policyanalyzer.googleapis.com", ...(config.scope ? ["cloudasset.googleapis.com"] : [])],
      readPosts: ps.map(policyUrl),
      // Key creation and upload are POSTs, refused anyway; signing and token minting are named here.
      denyPaths: [/:(signBlob|signJwt|generateAccessToken|generateIdToken)/i],
    };
  },

  async pull(client, config, secret, warn) {
    const h = { authorization: `Bearer ${await secret(String(config.accessToken))}`, accept: "application/json" };
    const out: InputFile[] = [];
    for (const p of projects(config)) {
      const accounts = await pages(client, `${IAM}/projects/${p}/serviceAccounts?pageSize=100`, h);
      accounts.forEach((d, i) => out.push(...kept(`service-accounts-${p}-${i + 1}.json`, d, "accounts")));
      const emails = accounts.flatMap((d) => (Array.isArray(d.accounts) ? d.accounts : []).map((a) => String((a as Doc).email)));
      for (const [i, email] of emails.entries()) {
        if (!EMAIL.test(email)) throw new InventoryError("gcp: a service account email that isn't one");
        const keys = (await client.get(`${IAM}/projects/${p}/serviceAccounts/${email}/keys?keyTypes=USER_MANAGED`, h)) as Doc;
        out.push(...kept(`keys-${p}-${i + 1}.json`, keys, "keys"));
      }
      out.push(...await optional(warn, "GCP", `the IAM policy of ${p}`, "resourcemanager.projects.getIamPolicy", async () => {
        const policy = (await client.post(policyUrl(p), JSON.stringify({ options: { requestedPolicyVersion: 3 } }), { ...h, "content-type": "application/json" })) as Doc;
        // Only service-account members are kept; people in the policy never reach a page.
        const bindings = (Array.isArray(policy.bindings) ? policy.bindings : []).map((b) => {
          const members = (Array.isArray((b as Doc).members) ? ((b as Doc).members as unknown[]) : []).filter((m) => String(m).startsWith("serviceAccount:"));
          return { role: (b as Doc).role, members };
        }).filter((b) => b.members.length);
        return [{ name: `iam-policy-${p}.json`, content: JSON.stringify({ bindings }) }];
      }));
      for (const type of ACTIVITY_TYPES) {
        out.push(...await optional(warn, "Policy Analyzer", `${type} for ${p}`, "roles/policyanalyzer.activityAnalysisViewer and the Policy Analyzer API", async () =>
          (await pages(client, `${PA}/projects/${p}/locations/global/activityTypes/${type}/activities:query`, h))
            .flatMap((d, i) => kept(`activities-${type}-${p}-${i + 1}.json`, d, "activities"))));
      }
    }
    if (typeof config.scope === "string") {
      const scope = config.scope;
      out.push(...await optional(warn, "Cloud Asset", `IAM policies under ${scope}`, "cloudasset.assets.searchAllIamPolicies", async () =>
        (await pages(client, `${CA}/${scope}:searchAllIamPolicies?query=memberTypes%3AserviceAccount&pageSize=500`, h)).flatMap((d, i) => {
          // Only service-account members are kept, as for the project policy.
          const results = (Array.isArray(d.results) ? (d.results as Doc[]) : []).map((r) => ({
            resource: r.resource, assetType: r.assetType,
            policy: { bindings: ((r.policy as Doc | undefined)?.bindings as Doc[] | undefined ?? []).map((b) => ({ role: b.role, members: (Array.isArray(b.members) ? b.members : []).filter((m) => String(m).startsWith("serviceAccount:")) })).filter((b) => b.members.length) },
          }));
          return kept(`iam-search-${i + 1}.json`, { results }, "results");
        })));
    }
    return out;
  },
};
