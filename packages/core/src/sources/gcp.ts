// Google Cloud import: one project's service accounts, their user-managed keys, the project's IAM
// policy and Policy Analyzer's last-authentication activities, as the APIs return them:
//   { accounts: [...] }    GET iam/v1/projects/{p}/serviceAccounts
//   { keys: [...] }        GET iam/v1/projects/{p}/serviceAccounts/{email}/keys?keyTypes=USER_MANAGED
//   { bindings: [...] }    POST cloudresourcemanager/v1/projects/{p}:getIamPolicy, saved as iam-policy-<p>.json
//   { activities: [...] }  GET policyanalyzer/v1/projects/{p}/locations/global/activityTypes/{t}/activities:query
//   { results: [...] }     GET cloudasset/v1/{scope}:searchAllIamPolicies?query=memberTypes:serviceAccount
//                          (roles on the organisation, folders and single resources; project-level
//                          results are skipped, since getIamPolicy already gives those by project id)
// Google omits an empty list, so `{}` is an empty page. Shapes from Google's public IAM and Policy
// Intelligence docs (docs.cloud.google.com/iam/docs/keys-list-get, …/service-accounts-list-edit,
// …/policy-intelligence/docs/activity-analyzer-service-account-authentication; read 2026-12-10).
//
// Each service account is a service account; each user-managed key a credential. Each role the
// project policy binds to it is a grant. Policy Analyzer lists every account and key it observed,
// with `lastAuthenticatedTime` (day granularity) only when it was used: one listed without it was
// never used in the observation period, so its grants are judged unused over that period. Use is
// known per account, not per role. GCP keeps no owner on a service account. A key list page that
// carries `privateKeyData` is refused.
import { correlationKey } from "../correlate.ts";
import { InventoryError, isoTime, readJson } from "../json.ts";
import type { Mapper } from "../mapper.ts";
import type { Access, Credential, Grant, Identity, InputFile } from "../types.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const list = (doc: unknown, key: string) => (isObj(doc) && Array.isArray(doc[key]) && doc[key].every(isObj) ? (doc[key] as Obj[]) : null);

const POLICY = /^iam-policy-([a-z][a-z0-9-]{4,28}[a-z0-9])\.json$/i;
const NEVER = "9999-12-31";
const DAY = 86_400_000;

function kindOf(doc: unknown): "accounts" | "keys" | "policy" | "activities" | "search" | "empty" | null {
  if (isObj(doc) && Object.keys(doc).length === 0) return "empty";
  if (list(doc, "accounts")?.every((a) => typeof a.email === "string")) return "accounts";
  if (list(doc, "keys")?.every((k) => str(k.name).includes("/keys/"))) return "keys";
  if (list(doc, "bindings")) return "policy";
  if (list(doc, "activities")) return "activities";
  if (list(doc, "results")?.every((r) => typeof r.resource === "string")) return "search";
  return null;
}

/** The grade a role name implies: basic roles by name, predefined ones by their last word. */
export function roleAccess(role: string): Access | undefined {
  if (role === "roles/owner") return "admin";
  if (role === "roles/editor") return "write";
  if (role === "roles/viewer") return "read";
  const last = role.split(".").pop()!.toLowerCase();
  if (/admin$/.test(last)) return "admin";
  if (/(viewer|reader)$/.test(last)) return "read";
  if (/(editor|writer|creator|user|developer|invoker|publisher)$/.test(last)) return "write";
  return undefined;
}

/** `.../serviceAccounts/<email>[/keys/<id>]` → the email and key id. */
const parts = (name: string) => /serviceAccounts\/([^/]+)(?:\/keys\/([^/]+))?$/.exec(name);

interface Seen { at: string | null; days: number }

function read(files: InputFile[]): Identity[] {
  const accounts: Obj[] = [];
  const keys = new Map<string, { k: Obj; file: string }[]>();
  // `scope` is where the role is granted: a project id, or `organizations/1`, `folders/2`, a resource.
  const roles = new Map<string, { scope: string; role: string }[]>();
  const seen = new Map<string, Seen>();
  for (const f of files) {
    const doc = readJson(f);
    const kind = kindOf(doc);
    if (kind === "accounts") accounts.push(...list(doc, "accounts")!);
    else if (kind === "keys") {
      const page = list(doc, "keys")!;
      if (page.some((k) => "privateKeyData" in k)) throw new InventoryError(`${f.name}: a key holds its private key; export the key list only, and delete this file`);
      for (const k of page) {
        const email = parts(str(k.name))?.[1] ?? "";
        keys.set(email, [...(keys.get(email) ?? []), { k, file: f.name }]);
      }
    } else if (kind === "policy") {
      const project = POLICY.exec(f.name)?.[1];
      if (!project) throw new InventoryError(`${f.name}: an IAM policy page is named iam-policy-<project>.json, so it says whose it is`);
      for (const b of list(doc, "bindings")!) {
        for (const m of Array.isArray(b.members) ? b.members : []) {
          const email = /^serviceAccount:(.+)$/.exec(str(m))?.[1];
          if (email) roles.set(email, [...(roles.get(email) ?? []), { scope: `projects/${project}`, role: str(b.role) }]);
        }
      }
    } else if (kind === "search") {
      for (const r of list(doc, "results")!) {
        if (r.assetType === "cloudresourcemanager.googleapis.com/Project") continue;
        const scope = str(r.resource).replace(/^\/\/cloudresourcemanager\.googleapis\.com\//, "").replace(/^\/\//, "");
        // ponytail: an IAM condition on a binding is ignored, so a conditional grant reads as unconditional.
        for (const b of isObj(r.policy) ? list(r.policy, "bindings") ?? [] : []) {
          for (const m of Array.isArray(b.members) ? b.members : []) {
            const email = /^serviceAccount:(.+)$/.exec(str(m))?.[1];
            if (email) roles.set(email, [...(roles.get(email) ?? []), { scope, role: str(b.role) }]);
          }
        }
      }
    } else if (kind === "activities") {
      for (const act of list(doc, "activities")!) {
        const p = isObj(act.observationPeriod) ? act.observationPeriod : {};
        const days = Math.round((Date.parse(str(p.endTime)) - Date.parse(str(p.startTime))) / DAY);
        const at = isObj(act.activity) && act.activity.lastAuthenticatedTime ? isoTime(act.activity.lastAuthenticatedTime, f.name) : null;
        const m = parts(str(act.fullResourceName));
        if (m && Number.isFinite(days)) seen.set(m[2] ? `key/${m[2]}` : m[1], { at, days });
      }
    }
  }

  return accounts.map((a): Identity => {
    const email = str(a.email);
    const use = seen.get(email);
    // Judged only when Policy Analyzer saw the account and it never authenticated.
    const usage: Partial<Grant> = use && use.at === null ? { lastUsedAt: null, usageKnown: true, observationDays: use.days } : { usageKnown: false };
    const grants = (roles.get(email) ?? []).map(({ scope, role }): Grant => {
      const access = roleAccess(role);
      return { id: `${scope.replace(/^projects\/(?=[^/]+$)/, "")}/${role}`, resource: `gcp:${scope}`, permission: role, ...(access && { access }), ...usage };
    });
    const credentials = (keys.get(email) ?? []).filter(({ k }) => k.disabled !== true).map(({ k, file: kf }): Credential => {
      const id = `key/${parts(str(k.name))?.[2] ?? ""}`;
      const expires = str(k.validBeforeTime);
      const keyUse = seen.get(id);
      return {
        id,
        type: "other",
        location: "platform",
        ...(k.validAfterTime ? { createdAt: isoTime(k.validAfterTime, kf) } : {}),
        ...(expires && !expires.startsWith(NEVER) ? { expiresAt: isoTime(expires, kf) } : {}),
        ...(keyUse ? { lastUsedAt: keyUse.at } : {}),
        managedBy: "user",
      };
    });
    const key = correlationKey("email", email);
    return {
      id: `gcp:serviceAccount/${email}`,
      kind: "service-account",
      platform: "gcp",
      displayName: str(a.displayName) || email,
      status: a.disabled === true ? "disabled" : "active",
      ...(use ? { lastUsedAt: use.at } : {}),
      credentials,
      grants,
      tags: [`project:${str(a.projectId)}`, ...(email.endsWith("-compute@developer.gserviceaccount.com") ? ["default-compute"] : [])],
      ...(key && { correlationKeys: [key] }),
      usageLevel: use ? "per-identity" : "none",
    };
  });
}

export const gcpMapper: Mapper = {
  name: "gcp",
  accepts: (doc) => kindOf(doc) !== null,
  parse: (files) => read(files),
};
