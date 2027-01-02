// AWS import: IAM Access Analyzer unused-access findings and IAM last-accessed reports, as the
// AWS CLI writes them (docs site, "Export your data"), and the role inventory: IAM's
// GetAccountAuthorizationDetails pages (roles, their policies and the policy documents) and
// GetRole responses (RoleLastUsed). Service-linked roles (path /aws-service-role/) belong to AWS and
// are skipped. Each role's trust policy becomes trust tags (trust.ts). IAM users are read only when the folder says which have a console password
// ({ ConsoleUsers: [...] }, from GetLoginProfile): a user without one is taken as non-human, with
// its own and its groups' policies, its active access keys (ListAccessKeys) and each key's last
// use (GetAccessKeyLastUsed, with AccessKeyId added, since the response doesn't carry it).
// https://docs.aws.amazon.com/IAM/latest/APIReference/API_UserDetail.html
// https://docs.aws.amazon.com/IAM/latest/APIReference/API_AccessKeyMetadata.html
// https://docs.aws.amazon.com/IAM/latest/APIReference/API_AccessKeyLastUsed.html
// Shapes, checked 2026-11-10 (role inventory 2026-12-10):
// https://docs.aws.amazon.com/access-analyzer/latest/APIReference/API_GetFindingV2.html
// https://docs.aws.amazon.com/access-analyzer/latest/APIReference/API_GetFindingRecommendation.html
// https://docs.aws.amazon.com/access-analyzer/latest/APIReference/API_GetAnalyzer.html
// https://docs.aws.amazon.com/IAM/latest/APIReference/API_GetServiceLastAccessedDetails.html
// https://docs.aws.amazon.com/IAM/latest/APIReference/API_GetAccountAuthorizationDetails.html
//   ("Policies returned by this operation are URL-encoded compliant with RFC 3986"; its own
//   sample shows plain JSON and the CLI writes objects, so all three are read)
// https://docs.aws.amazon.com/IAM/latest/APIReference/API_RoleDetail.html
// https://docs.aws.amazon.com/IAM/latest/APIReference/API_RoleLastUsed.html
//   (LastUsedDate "is null if the role has not been used within the IAM tracking period",
//   the trailing 400 days)
import { InventoryError, isoTime, readJson } from "../json.ts";
import type { AwsRecommendation, Mapper, SourceNotes } from "../mapper.ts";
import { oidcTrustTag } from "../trust.ts";
import type { Access, Grant, Identity, InputFile } from "../types.ts";

/** The window for last-accessed data when no analyzer configuration is given. */
export const AWS_WINDOW_DAYS = 90;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);

type Kind = "analyzer" | "finding" | "recommendation" | "lastAccessed" | "authDetails" | "role" | "accessKeys" | "keyLastUsed" | "consoleUsers";
function kindOf(o: Obj): Kind | null {
  if (isObj(o.analyzer)) return "analyzer";
  if (typeof o.findingType === "string" && typeof o.resource === "string") return "finding";
  if (Array.isArray(o.recommendedSteps) && typeof o.resourceArn === "string") return "recommendation";
  if (Array.isArray(o.ServicesLastAccessed) && typeof o.JobStatus === "string") return "lastAccessed";
  if (["RoleDetailList", "Policies", "UserDetailList", "GroupDetailList"].some((k) => Array.isArray(o[k]))) return "authDetails";
  if (isObj(o.Role) && typeof o.Role.Arn === "string") return "role";
  if (Array.isArray(o.AccessKeyMetadata)) return "accessKeys";
  if (isObj(o.AccessKeyLastUsed) && typeof o.AccessKeyId === "string") return "keyLastUsed";
  if (Array.isArray(o.ConsoleUsers)) return "consoleUsers";
  return null;
}

/** A file holds one CLI response or an array of them (the export commands' loops write arrays). */
const docs = (doc: unknown): Obj[] | null => {
  const list = Array.isArray(doc) ? doc : [doc];
  return list.length > 0 && list.every((o) => isObj(o) && kindOf(o) !== null) ? (list as Obj[]) : null;
};

/**
 * IAM records no use of iam:PassRole, and last-accessed data leaves out data-plane actions.
 * ponytail: a short list of the common data-plane actions; AWS publishes no complete one.
 */
const UNOBSERVABLE =
  /^(iam:PassRole|s3:(Get|Put|Delete)Object\w*|s3:(AbortMultipartUpload|RestoreObject)|dynamodb:(GetItem|PutItem|UpdateItem|DeleteItem|Query|Scan|Batch\w+|TransactGetItems|TransactWriteItems)|lambda:Invoke\w*|sqs:(SendMessage\w*|ReceiveMessage|DeleteMessage\w*)|sns:Publish\w*|kinesis:(PutRecords?|GetRecords)|firehose:PutRecord\w*|logs:PutLogEvents)$/;

/** ponytail: verb-based access level; AWS's per-action access-level table is the upgrade. */
function access(action: string): Access {
  const [service, verb = ""] = action.split(":");
  if (verb === "*") return "other"; // service-level: which actions the role holds is unknown
  if (/^(Get|List|Describe|Head|Lookup|Search|Select|View|BatchGet)/.test(verb)) return "read";
  return ["iam", "organizations", "sts", "kms"].includes(service) || verb.startsWith("Delete") ? "admin" : "write";
}

const roleArn = (arn: unknown) => typeof arn === "string" && /^arn:aws[\w-]*:iam::\d{12}:role\/.+/.test(arn);
const userArn = (arn: unknown) => typeof arn === "string" && /^arn:aws[\w-]*:iam::\d{12}:user\/.+/.test(arn);
const serviceLinked = (o: Obj) => String(o.Path ?? "").startsWith("/aws-service-role/");

const ADMIN_SERVICES = new Set(["iam", "organizations", "sts", "kms"]);
const RANK: Access[] = ["read", "other", "write", "admin"];
/** A policy action, wildcards included: `*` and `iam:*` are admin, any other `svc:*` write. */
const actionAccess = (a: string): Access =>
  a === "*" ? "admin" : a.endsWith(":*") ? (ADMIN_SERVICES.has(a.split(":")[0]) ? "admin" : "write") : access(a);

/** A policy document as IAM (URL-encoded or plain JSON text) or the CLI (an object) gives it. */
function policyDoc(v: unknown): Obj | null {
  if (isObj(v)) return v;
  if (typeof v !== "string") return null;
  try {
    const doc: unknown = JSON.parse(v.trimStart().startsWith("{") ? v : decodeURIComponent(v));
    return isObj(doc) ? doc : null;
  } catch {
    return null;
  }
}

/**
 * The broadest access a policy's Allow statements give. An Allow with NotAction is admin.
 * ponytail: Resource and Condition are ignored, so a scoped policy reads as broad as its actions.
 */
function policyAccess(doc: Obj | null): Access {
  if (!doc) return "other";
  let best = -1;
  for (const s of [doc.Statement].flat().filter(isObj)) {
    if (s.Effect !== "Allow") continue;
    if ("NotAction" in s) return "admin";
    for (const a of [s.Action].flat()) best = Math.max(best, RANK.indexOf(actionAccess(String(a))));
  }
  return best < 0 ? "other" : RANK[best];
}

/** Condition keys that tie a public principal back to someone in particular. */
const NARROWS = /^(aws:(principal(arn|account|orgid|orgpaths)|source(arn|account|orgid|ip|vpc|vpce))|sts:externalid)$/;

/** Each condition as [operator without its set prefix and IfExists, lower-case key, values]. */
const conditions = (s: Obj): [string, string, string[]][] =>
  Object.entries(isObj(s.Condition) ? s.Condition : {}).flatMap(([op, keys]) =>
    Object.entries(isObj(keys) ? keys : {}).map(([k, v]): [string, string, string[]] =>
      [op.replace(/^For(Any|All)Values?:/, "").replace(/IfExists$/, ""), k.toLowerCase(), [v].flat().map(String)]));

/** The trust tags (trust.ts) a role's trust policy gives. SAML and AWS service principals give none. */
function trustTags(doc: Obj): string[] {
  const tags = ["trust-read"];
  for (const s of [doc.Statement].flat().filter(isObj)) {
    if (s.Effect !== "Allow" || ![s.Action].flat().some((a) => /^(\*|sts:\*|sts:AssumeRole\w*)$/i.test(String(a)))) continue;
    const principal = isObj(s.Principal) ? s.Principal : {};
    const conds = conditions(s);
    if (s.Principal === "*" || "NotPrincipal" in s || [principal.AWS].flat().includes("*")) {
      const narrowed = conds.some(([op, k, v]) => !/Not|^Null$/.test(op) && NARROWS.test(k) && !v.includes("*"));
      if (!narrowed) tags.push("trust:any-principal");
    }
    for (const federated of [principal.Federated].flat().filter((f): f is string => typeof f === "string")) {
      if (federated.includes(":saml-provider/")) continue;
      const issuer = federated.replace(/^arn:aws[\w-]*:iam::\d{12}:oidc-provider\//, "");
      const subs = conds.filter(([, k]) => k === `${issuer.toLowerCase()}:sub`);
      // Conditions are ANDed, so an exact match is the narrowest; values under one operator are ORed.
      const exact = subs.find(([op]) => op === "StringEquals");
      const like = subs.find(([op]) => op === "StringLike");
      const [, , values] = exact ?? like ?? [];
      if (values) tags.push(...values.map((v) => oidcTrustTag(issuer, v, !!exact)));
      else tags.push(subs.length ? `trust-unread:${issuer}` : oidcTrustTag(issuer, ""));
    }
  }
  return tags;
}

function addTrust(identity: Identity, document: unknown) {
  const doc = policyDoc(document);
  if (doc) identity.tags = [...new Set([...(identity.tags ?? []), ...trustTags(doc)])];
}

interface Role {
  identity: Identity;
  grants: Map<string, Grant>;
  /** Identity-level last use from each source that records it; null means "none in its window". */
  lastUsed: (string | null)[];
  sources: Set<string>;
  recommendations: AwsRecommendation[];
}

function read(files: InputFile[]) {
  const items = files.flatMap((file) => {
    const list = docs(readJson(file));
    if (!list) throw new InventoryError(`${file.name}: not an AWS export this tool reads`);
    return list.map((o) => ({ file: file.name, o, kind: kindOf(o)! }));
  });

  const ages = new Set(items.filter((i) => i.kind === "analyzer").map((i) => (i.o.analyzer as Obj).configuration)
    .map((c) => (isObj(c) && isObj(c.unusedAccess) ? c.unusedAccess.unusedAccessAge : undefined)));
  if (ages.size > 1) throw new InventoryError("the analyzer files give different unusedAccessAge windows; analyze one analyzer at a time");
  const age = [...ages][0];
  if (age !== undefined && !(Number.isInteger(age) && (age as number) > 0)) {
    throw new InventoryError("the analyzer file has no unusedAccess.unusedAccessAge; export an unused-access analyzer");
  }
  if (age === undefined && items.some((i) => i.kind === "finding")) {
    throw new InventoryError("Access Analyzer findings need the analyzer's window: add the output of aws accessanalyzer get-analyzer");
  }
  const window = (age as number | undefined) ?? AWS_WINDOW_DAYS;

  const roles = new Map<string, Role>();
  const role = (arn: string, file: string): Role => {
    let r = roles.get(arn);
    if (!r) {
      const identity: Identity = { id: `aws:${arn}`, kind: "service-account", platform: "aws", displayName: arn.slice(arn.lastIndexOf("/") + 1), status: "active" };
      r = { identity, grants: new Map(), lastUsed: [], sources: new Set(), recommendations: [] };
      roles.set(arn, r);
    }
    r.sources.add(file);
    return r;
  };
  const addGrant = (r: Role, action: string, lastUsedAt: string | null) => {
    const known = !UNOBSERVABLE.test(action);
    const prev = r.grants.get(action);
    const latest = [prev?.lastUsedAt ?? null, lastUsedAt].filter((t): t is string => t !== null).sort().pop() ?? null;
    r.grants.set(action, {
      id: action,
      resource: `aws:${action.split(":")[0]}:*`,
      permission: action,
      access: access(action),
      ...(known ? { lastUsedAt: latest, usageKnown: true, observationDays: window } : { usageKnown: false }),
    });
  };

  // Managed policy documents (default version) by ARN, from every authorization-details page.
  const policies = new Map<string, Obj | null>();
  for (const { o } of items.filter((i) => i.kind === "authDetails")) {
    for (const p of arr(o.Policies)) {
      const v = arr(p.PolicyVersionList).find((x) => x.IsDefaultVersion === true);
      policies.set(String(p.Arn), policyDoc(v?.Document));
    }
  }
  const addPolicy = (r: Role, id: string, resource: string, name: string, doc: Obj | null) => {
    // IAM keeps no use record per policy; the role's own last use is its identity-level use.
    r.grants.set(id, { id, resource, permission: name, access: policyAccess(doc), usageKnown: false });
  };

  for (const { file, o, kind } of items) {
    if (kind === "authDetails") {
      for (const d of arr(o.RoleDetailList)) {
        if (!roleArn(d.Arn) || serviceLinked(d)) continue;
        const arn = d.Arn as string;
        const r = role(arn, file);
        r.identity.createdAt = isoTime(d.CreateDate, file);
        addTrust(r.identity, d.AssumeRolePolicyDocument);
        for (const m of arr(d.AttachedManagedPolicies)) {
          const pArn = String(m.PolicyArn);
          addPolicy(r, pArn, pArn, String(m.PolicyName), policies.get(pArn) ?? null);
        }
        for (const p of arr(d.RolePolicyList)) addPolicy(r, `${arn}#inline/${String(p.PolicyName)}`, arn, String(p.PolicyName), policyDoc(p.PolicyDocument));
      }
    } else if (kind === "role") {
      const d = o.Role as Obj;
      if (!roleArn(d.Arn) || serviceLinked(d)) continue;
      const r = role(d.Arn as string, file);
      r.identity.createdAt ??= isoTime(d.CreateDate, file);
      addTrust(r.identity, d.AssumeRolePolicyDocument);
      r.lastUsed.push(isoTime(isObj(d.RoleLastUsed) ? d.RoleLastUsed.LastUsedDate : null, file));
    } else if (kind === "finding") {
      if (o.status !== "ACTIVE" || o.resourceType !== "AWS::IAM::Role" || !roleArn(o.resource)) continue;
      const r = role(o.resource as string, file);
      for (const d of arr(o.findingDetails)) {
        if (isObj(d.unusedIamRoleDetails)) r.lastUsed.push(isoTime(d.unusedIamRoleDetails.lastAccessed, file));
        const p = d.unusedPermissionDetails;
        if (!isObj(p) || typeof p.serviceNamespace !== "string") continue;
        const actions = arr(p.actions);
        if (actions.length === 0) addGrant(r, `${p.serviceNamespace}:*`, isoTime(p.lastAccessed, file));
        for (const a of actions) {
          const name = String(a.action);
          addGrant(r, name.includes(":") ? name : `${p.serviceNamespace}:${name}`, isoTime(a.lastAccessed, file));
        }
      }
    } else if (kind === "recommendation") {
      if (o.status !== "SUCCEEDED" || !roleArn(o.resourceArn)) continue;
      const r = role(o.resourceArn as string, file);
      for (const step of arr(o.recommendedSteps).map((s) => s.unusedPermissionsRecommendedStep).filter(isObj)) {
        r.recommendations.push({
          action: String(step.recommendedAction),
          ...(typeof step.existingPolicyId === "string" ? { existingPolicyId: step.existingPolicyId } : {}),
          ...(typeof step.recommendedPolicy === "string" ? { recommendedPolicy: step.recommendedPolicy } : {}),
        });
      }
    } else if (kind === "lastAccessed") {
      if (o.JobStatus !== "COMPLETED") throw new InventoryError(`${file}: the last-accessed job is ${String(o.JobStatus)}, not COMPLETED`);
      if (o.IsTruncated === true) throw new InventoryError(`${file}: the last-accessed report is truncated; export every page`);
      const services = arr(o.ServicesLastAccessed);
      const arn = o.Arn ?? services.map((s) => s.LastAuthenticatedEntity).find(roleArn);
      if (typeof arn !== "string") throw new InventoryError(`${file}: no role ARN; add it with --query "merge(@, {Arn: ...})" (https://nhi-toolkit.ai-automation-tools.dev/docs/scope-drift-trimmer-exports.html#export-from-aws)`);
      if (!roleArn(arn)) continue; // a user, group or policy report
      const r = role(arn, file);
      const times = services.map((s) => isoTime(s.LastAuthenticated, file));
      r.lastUsed.push(times.filter((t) => t !== null).sort().pop() ?? null);
      services.forEach((s, i) => {
        const tracked = arr(s.TrackedActionsLastAccessed);
        addGrant(r, `${String(s.ServiceNamespace)}:*`, times[i]);
        for (const a of tracked) addGrant(r, `${String(s.ServiceNamespace)}:${String(a.ActionName)}`, isoTime(a.LastAccessedTime, file));
      });
    }
  }
  readUsers(items, policies, role, addPolicy);
  return [...roles.values()];
}

/** IAM users without a console password, when the folder says which users have one. */
function readUsers(items: { file: string; o: Obj; kind: Kind }[], policies: Map<string, Obj | null>, role: (arn: string, file: string) => Role,
  addPolicy: (r: Role, id: string, resource: string, name: string, doc: Obj | null) => void) {
  const consoleDocs = items.filter((i) => i.kind === "consoleUsers");
  if (!consoleDocs.length) return;
  const people = new Set(consoleDocs.flatMap((i) => (i.o.ConsoleUsers as unknown[]).map(String)));
  const groups = new Map(items.filter((i) => i.kind === "authDetails").flatMap((i) => arr(i.o.GroupDetailList)).map((g) => [String(g.GroupName), g]));
  const keys = new Map<string, Obj[]>();
  for (const k of items.filter((i) => i.kind === "accessKeys").flatMap((i) => arr(i.o.AccessKeyMetadata))) keys.set(String(k.UserName), [...(keys.get(String(k.UserName)) ?? []), k]);
  const used = new Map(items.filter((i) => i.kind === "keyLastUsed").map((i) => [String(i.o.AccessKeyId), { u: i.o.AccessKeyLastUsed as Obj, file: i.file }]));
  for (const { file, o } of items.filter((i) => i.kind === "authDetails")) {
    for (const d of arr(o.UserDetailList)) {
      if (!userArn(d.Arn) || people.has(String(d.UserName))) continue;
      const arn = d.Arn as string;
      const r = role(arn, file);
      r.identity.createdAt = isoTime(d.CreateDate, file);
      r.identity.tags = ["iam-user"];
      for (const m of arr(d.AttachedManagedPolicies)) addPolicy(r, String(m.PolicyArn), String(m.PolicyArn), String(m.PolicyName), policies.get(String(m.PolicyArn)) ?? null);
      for (const p of arr(d.UserPolicyList)) addPolicy(r, `${arn}#inline/${String(p.PolicyName)}`, arn, String(p.PolicyName), policyDoc(p.PolicyDocument));
      for (const gName of (Array.isArray(d.GroupList) ? d.GroupList : []).map(String)) {
        const g = groups.get(gName);
        if (!g) continue;
        for (const m of arr(g.AttachedManagedPolicies)) addPolicy(r, `group/${gName}/${String(m.PolicyArn)}`, String(m.PolicyArn), String(m.PolicyName), policies.get(String(m.PolicyArn)) ?? null);
        for (const p of arr(g.GroupPolicyList)) addPolicy(r, `group/${gName}#inline/${String(p.PolicyName)}`, String(g.Arn), String(p.PolicyName), policyDoc(p.PolicyDocument));
      }
      // Inactive keys can't sign a request; only active ones are credentials.
      const active = (keys.get(String(d.UserName)) ?? []).filter((k) => k.Status === "Active");
      r.identity.credentials = active.map((k) => {
        const u = used.get(String(k.AccessKeyId));
        const lastUsedAt = u ? isoTime(u.u.LastUsedDate, u.file) : undefined;
        if (u) r.lastUsed.push(lastUsedAt ?? null);
        return { id: `access-key/${String(k.AccessKeyId)}`, type: "access-key" as const, fingerprint: String(k.AccessKeyId), location: "unknown" as const,
          createdAt: isoTime(k.CreateDate, file), expiresAt: null, ...(u && { lastUsedAt: lastUsedAt ?? null }) };
      });
    }
  }
}

function toIdentity(r: Role): Identity {
  const used = r.lastUsed.filter((t): t is string => t !== null).sort().pop();
  const perGrant = [...r.grants.values()].some((g) => g.usageKnown);
  return {
    ...r.identity,
    // A role read only from its inventory has, at best, GetRole's identity-level last use.
    ...(perGrant ? {} : { usageLevel: r.lastUsed.length ? "per-identity" : "none" }),
    // Unknown (absent) unless a source records identity-level use; never inferred.
    ...(r.lastUsed.length ? { lastUsedAt: used ?? null } : {}),
    grants: [...r.grants.values()].sort((a, b) => a.id.localeCompare(b.id)),
  };
}

export const awsMapper: Mapper = {
  name: "aws",
  accepts: (doc) => docs(doc) !== null,
  parse: (files) => read(files).map(toIdentity),
  // The analyzer judged each finding at analyzedAt; a last-accessed report covers use up to
  // JobCompletionDate.
  dataTimes: (files) =>
    files.flatMap((f) => (docs(readJson(f)) ?? []).map((o) => {
      const k = kindOf(o);
      return isoTime(k === "finding" ? o.analyzedAt : k === "lastAccessed" ? o.JobCompletionDate : null, f.name);
    })).filter((t): t is string => t !== null),
  notes(files): SourceNotes {
    const roles = read(files);
    const recs = roles.filter((r) => r.recommendations.length);
    return {
      sources: Object.fromEntries(roles.map((r) => [r.identity.id, [...r.sources].sort()])),
      ...(recs.length ? { awsRecommendations: Object.fromEntries(recs.map((r) => [r.identity.id, r.recommendations])) } : {}),
    };
  },
};
