// Entra import: a Microsoft Graph export of service principals (with owners expanded),
// their appRoleAssignments, oauth2PermissionGrants and the beta servicePrincipalSignInActivity
// report, written by the docs site's PowerShell export as { "value": [...] } files. Shapes,
// checked 2026-11-10:
// https://learn.microsoft.com/graph/api/resources/serviceprincipal
// https://learn.microsoft.com/graph/api/resources/approleassignment
// https://learn.microsoft.com/graph/api/resources/oauth2permissiongrant
// https://learn.microsoft.com/graph/api/resources/serviceprincipalsigninactivity?view=graph-rest-beta
// Applications, federated credentials and Entra Agent ID, checked 2026-12-10:
// https://learn.microsoft.com/graph/api/resources/application
// https://learn.microsoft.com/graph/api/resources/passwordcredential ("hint": the first three
//   characters of the password; "secretText" only on addPassword) and .../keycredential
// https://learn.microsoft.com/graph/api/application-list-federatedidentitycredentials
// https://learn.microsoft.com/graph/api/resources/agentidentity?view=graph-rest-beta
// An application's secrets and certificates are where client credentials usually live, so they
// join its service principal's credentials. A federated credential has no secret at all.
// The sign-in report needs Entra ID P1 or P2:
// https://learn.microsoft.com/entra/identity/monitoring-health/concept-usage-insights-report
import { correlationKey } from "../correlate.ts";
import { isoTime, readJson } from "../json.ts";
import type { Mapper, SourceNotes } from "../mapper.ts";
import { oidcTrustTag } from "../trust.ts";
import type { Access, Credential, Grant, Identity, InputFile } from "../types.ts";

/** Entra keeps no per-permission use, so this tool judges every grant over a fixed window. */
export const ENTRA_WINDOW_DAYS = 90;
const DAY = 86_400_000;
/** Microsoft's own tenant: its first-party service principals aren't the reviewer's NHIs. */
const MICROSOFT_TENANT = "f8cdef31-a31e-4b4a-93e4-5f571e91255a";
const GRAPH_APP_ID = "00000003-0000-0000-c000-000000000000";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const str = (v: unknown) => (typeof v === "string" ? v : "");

type Kind = "sp" | "assignment" | "grant" | "signIn" | "app" | "fic";
function kindOf(o: Obj): Kind | null {
  if ("lastSignInActivity" in o) return "signIn";
  if ("issuer" in o && "subject" in o && "audiences" in o) return "fic";
  // An agent identity is a service principal; the cast page may leave out servicePrincipalType.
  if ("agentIdentityBlueprintId" in o) return "sp";
  if ("appId" in o && ("passwordCredentials" in o || "keyCredentials" in o) && !("servicePrincipalType" in o) && !("appRoles" in o && "appOwnerOrganizationId" in o)) return "app";
  if ("appRoleId" in o && "principalId" in o && "resourceId" in o) return "assignment";
  if ("clientId" in o && "consentType" in o && "scope" in o) return "grant";
  if ("servicePrincipalType" in o || "appRoles" in o) return "sp";
  return null;
}

/** True when an @odata.context URL is Microsoft Graph's own. */
function isGraphContext(context: string): boolean {
  try {
    return new URL(context).hostname === "graph.microsoft.com";
  } catch {
    return false;
  }
}

/** The application a federated-credential page belongs to: Graph names it in @odata.context. */
const ficOwner = (context: string) => /applications(?:\('|\/)([0-9a-f-]{36})/i.exec(context)?.[1] ?? null;

/** A Graph collection page; an empty one counts when Graph's @odata.context says what it is. */
function items(doc: unknown): Obj[] | null {
  if (!isObj(doc) || !Array.isArray(doc.value)) return null;
  if (doc.value.length === 0) return isGraphContext(str(doc["@odata.context"])) ? [] : null;
  return doc.value.every((o) => isObj(o) && kindOf(o) !== null) ? (doc.value as Obj[]) : null;
}

/** ponytail: name-based access level; Microsoft's permissions reference is the upgrade. */
function access(permission: string): Access {
  if (/^(RoleManagement|AppRoleAssignment|Application|Directory|Policy)\.ReadWrite|AccessAsUser/.test(permission)) return "admin";
  if (/ReadWrite|Send|Write|Manage|Create|Delete|Invite|FullControl|Impersonat/.test(permission)) return "write";
  return /Read/.test(permission) ? "read" : "other";
}

function credentials(sp: Obj, file: string, prefix = ""): Credential[] {
  // Only ids and dates are copied. secretText, hint and key never leave this function.
  const cred = (c: Obj, type: Credential["type"]): Credential => ({
    id: `${prefix}${type === "certificate" ? "keyCredential" : "passwordCredential"}/${str(c.keyId)}`,
    type,
    ...(/^[A-Za-z0-9:_-]{4,64}$/.test(str(c.keyId)) ? { fingerprint: str(c.keyId) } : {}),
    location: "platform",
    createdAt: isoTime(c.startDateTime, file),
    expiresAt: isoTime(c.endDateTime, file),
  });
  return [...arr(sp.passwordCredentials).map((c) => cred(c, "api-key")), ...arr(sp.keyCredentials).map((c) => cred(c, "certificate"))];
}

function owner(sp: Obj): Identity["owner"] {
  if (!Array.isArray(sp.owners)) return undefined; // not exported: unknown, not "none"
  const o = arr(sp.owners)[0];
  if (!o) return null;
  const email = [o.mail, o.userPrincipalName].map(str).find((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
  return { ...(str(o.displayName) ? { name: str(o.displayName) } : {}), ...(email ? { email } : {}) };
}

function read(files: InputFile[], asOf: Date) {
  const all = files.flatMap((f) => {
    const doc = readJson(f);
    const app = isObj(doc) ? ficOwner(str(doc["@odata.context"])) : null;
    return (items(doc) ?? []).map((o) => ({ file: f.name, o, kind: kindOf(o)!, app }));
  });
  const of = (k: Kind) => all.filter((i) => i.kind === k);
  // The same service principal can come from both the list and the agent-identity page: merge.
  const sps = new Map<string, (typeof all)[number]>();
  for (const i of of("sp")) {
    const before = sps.get(str(i.o.id));
    sps.set(str(i.o.id), before ? { ...i, o: { ...before.o, ...i.o } } : i);
  }
  const apps = new Map(of("app").map((i) => [str(i.o.appId), i]));
  // The tenant's own: an app registration exists only in the tenant that publishes the app, so the
  // owners of service principals that have one. Unknown when no application page was exported.
  const home = new Set([...sps.values()].filter(({ o }) => apps.has(str(o.appId))).map(({ o }) => str(o.appOwnerOrganizationId)).filter(Boolean));
  const fics = of("fic");
  const signIns = new Map(of("signIn").map((i) => [str(i.o.appId), i]));
  const since = asOf.getTime() - ENTRA_WINDOW_DAYS * DAY;

  const resourceName = (resourceId: string, permission: string) => {
    const r = sps.get(resourceId)?.o;
    return r && str(r.appId) === GRAPH_APP_ID ? `graph:${permission}` : `${str(r?.displayName) || resourceId}:${permission}`;
  };

  return [...sps.values()]
    .filter(({ o }) => str(o.appOwnerOrganizationId) !== MICROSOFT_TENANT)
    .map(({ file, o: sp }) => {
      const sources = new Set([file]);
      const signIn = signIns.get(str(sp.appId));
      // The latest timestamp across the report's sign-in kinds; null when it records none.
      const lastUsedAt = signIn
        ? (Object.entries(signIn.o).filter(([k, v]) => k.endsWith("SignInActivity") && isObj(v))
            .map(([, v]) => isoTime((v as Obj).lastSignInDateTime, signIn.file))
            .filter((t): t is string => t !== null).sort().pop() ?? null)
        : undefined;
      if (signIn) sources.add(signIn.file);
      // Entra records sign-ins per app, not per permission: grants are judged only when the
      // app never signed in inside the window. Otherwise their use is unknown.
      const usage: Partial<Grant> =
        lastUsedAt === undefined || (lastUsedAt !== null && Date.parse(lastUsedAt) >= since)
          ? { usageKnown: false }
          : { lastUsedAt: null, usageKnown: true, observationDays: ENTRA_WINDOW_DAYS };

      const grants: Grant[] = [];
      for (const { file, o: a } of of("assignment").filter((i) => str(i.o.principalId) === str(sp.id))) {
        sources.add(file);
        const role = arr(sps.get(str(a.resourceId))?.o.appRoles).find((r) => str(r.id) === str(a.appRoleId));
        const permission = str(role?.value) || str(a.appRoleId);
        grants.push({
          id: `appRoleAssignment/${str(a.id)}`,
          resource: resourceName(str(a.resourceId), permission),
          permission,
          access: access(permission),
          grantedAt: isoTime(a.createdDateTime, file),
          ...usage,
        });
      }
      for (const { file, o: g } of of("grant").filter((i) => str(i.o.clientId) === str(sp.id))) {
        sources.add(file);
        for (const scope of str(g.scope).split(/\s+/).filter(Boolean)) {
          grants.push({
            id: `oauth2PermissionGrant/${str(g.id)}/${scope}`,
            resource: resourceName(str(g.resourceId), scope),
            permission: scope,
            access: access(scope),
            ...(g.consentType === "AllPrincipals" ? { grantedBy: "admin consent for all users" } : {}),
            ...usage,
          });
        }
      }

      // A person signed in through an app built for unattended use: the report's delegated-client
      // sign-in, inside the window, on an app holding application permissions and no delegated ones.
      const delegatedAt = signIn && isObj(signIn.o.delegatedClientSignInActivity)
        ? isoTime((signIn.o.delegatedClientSignInActivity as Obj).lastSignInDateTime, signIn.file) : null;
      const interactive = delegatedAt && Date.parse(delegatedAt) >= since && grants.length > 0
        && grants.every((g) => g.id.startsWith("appRoleAssignment/")) ? [`interactive-use:${delegatedAt.slice(0, 10)}`] : [];
      const thirdParty = home.size && str(sp.appOwnerOrganizationId) && !home.has(str(sp.appOwnerOrganizationId))
        ? ["third-party", `publisher:${str(sp.appOwnerOrganizationId)}`, ...(isObj(sp.verifiedPublisher) && str(sp.verifiedPublisher.verifiedPublisherId) ? ["verified-publisher"] : [])]
        : [];
      const own = owner(sp);
      const app = apps.get(str(sp.appId));
      if (app) sources.add(app.file);
      const appFics = app ? fics.filter((f) => f.app === str(app.o.id)) : [];
      for (const f of appFics) sources.add(f.file);
      // Entra compares a subject literally. A flexible credential has an expression instead of one.
      const trusts = appFics.map(({ o: f }) => (!str(f.subject) && f.claimsMatchingExpression
        ? `trust-unread:${str(f.issuer)}` : oidcTrustTag(str(f.issuer), str(f.subject), true)));
      const tags = [...new Set([...thirdParty, ...interactive, ...trusts])];
      const creds = [
        ...credentials(sp, file),
        ...(app ? credentials(app.o, app.file, "application/") : []),
        ...appFics.map(({ o: f }): Credential => ({ id: `federatedIdentityCredential/${str(f.id)}`, type: "other", location: "platform" })),
      ];
      const identity: Identity = {
        id: `azure-entra:sp/${str(sp.id)}`,
        kind: "agentIdentityBlueprintId" in sp ? "ai-agent" : sp.servicePrincipalType === "ManagedIdentity" ? "workload" : "oauth-app",
        platform: "azure-entra",
        displayName: str(sp.displayName) || str(sp.appId),
        ...(own !== undefined ? { owner: own } : {}),
        status: sp.accountEnabled === false ? "disabled" : "active",
        ...(lastUsedAt !== undefined ? { lastUsedAt } : {}),
        ...(creds.length ? { credentials: creds } : {}),
        grants,
        ...(str(sp.appId) && { correlationKeys: [correlationKey("appid", str(sp.appId))!] }),
        ...(tags.length && { tags }),
      };
      return { identity, sources: [...sources].sort() };
    });
}

export const entraMapper: Mapper = {
  name: "entra",
  accepts: (doc) => items(doc) !== null,
  parse: (files, asOf = new Date()) => read(files, asOf).map((r) => r.identity),
  notes: (files, asOf = new Date()): SourceNotes => ({
    sources: Object.fromEntries(read(files, asOf).map((r) => [r.identity.id, r.sources])),
  }),
};
