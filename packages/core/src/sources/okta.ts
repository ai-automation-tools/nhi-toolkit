// Okta import: service apps from the OAuth Client API, their scope grants and 90 days of System
// Log events for them, as the docs site's PowerShell export writes them (one JSON array per page).
// Shapes, checked 2026-11-21:
// https://developer.okta.com/docs/api/openapi/okta-oauth/oauth/client/listclients
//   ("Okta uses the app ID for the client_id"; client_secret is only returned on create)
// https://developer.okta.com/docs/api/openapi/okta-management/management/tags/applicationgrants/other/listscopeconsentgrants
// https://developer.okta.com/docs/api/openapi/okta-management/management/tags/systemlog/other/listlogevents
// https://developer.okta.com/docs/reference/api/event-types/
// https://developer.okta.com/docs/reference/system-log-query/ ("System Log data older than 90 days isn't returned")
// https://developer.okta.com/docs/api/openapi/okta-management/management/tags/apitoken/other/listapitokens
//   (active tokens' metadata only; checked 2026-12-10: no token value and no last-used field, and the
//   reference names the field `name` while its example says `tokenName`, so both are read)
// https://developer.okta.com/docs/api/openapi/okta-management/management/tags/apiserviceintegrations/other/listapiserviceintegrationinstances
//   (checked 2026-12-10: id, type, name, createdAt, createdBy, grantedScopes; the reference doesn't
//   say whether an instance also lists as an OAuth client, so one whose id or client link matches a
//   listed service app is folded into that app instead of listed twice)
// https://developer.okta.com/docs/api/secures-ai/openapi/secures-ai-workload-principals/secures-ai-workload-principals/agentregistration
//   (Okta for AI Agents, Beta; checked 2026-12-14 against the reference's own schema: an AIAgent has
//   id, status ACTIVE/INACTIVE/STAGED, source, profile.name, created, signOnProvider.appInstanceId
//   and the deprecated appId, and no owner and no last-used field. Owners are kept on AI agent
//   providers, whose free-form `configuration` can hold the provider's own credentials, so
//   providers aren't read and an agent's owner stays unknown. Its JWKs are public keys; only their
//   ids, status and dates are kept.)
// Okta documents neither which LogEvent field names the OAuth client nor where a token's scopes
// sit, and says debugData keys "aren't guaranteed to be stable". So events are matched to an app
// by actor id, the scopes are read from debugData.grantedScopes, and the evidence says both are
// inference.
import { InventoryError, isoTime, readJson } from "../json.ts";
import type { Mapper, SourceNotes } from "../mapper.ts";
import type { Access, Grant, Identity, InputFile } from "../types.ts";

/** Okta keeps 90 days of System Log, so every Okta grant is judged over that window. */
export const OKTA_WINDOW_DAYS = 90;
const DAY = 86_400_000;

/** Access tokens from the org authorization server (okta.* scopes) and from a custom one. */
const TOKEN_EVENTS = new Set(["app.oauth2.token.grant.access_token", "app.oauth2.as.token.grant.access_token"]);

/**
 * The System Log write events that count as use of a .manage scope. Okta logs writes, not
 * reads, so a .manage scope carried in tokens with none of these events reads as read-only use.
 * This mapping is this tool's inference, not Okta's: bump `version` when it changes.
 * ponytail: three scopes; an unmapped .manage scope is never read as read-only.
 */
export const OKTA_WRITE_EVENTS: { version: string; prefixes: Record<string, string[]> } = {
  version: "2026-11-21",
  prefixes: {
    "okta.users.manage": ["user.lifecycle.", "user.account."],
    "okta.groups.manage": ["group."],
    "okta.apps.manage": ["application."],
  },
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : "");

type Kind = "client" | "grant" | "event" | "token" | "integration" | "agent" | "jwk";
/** An agent's keys page is named for the agent, as GitHub's deploy-key pages are for their repository. */
export const OKTA_AGENT_JWKS = /^ai-agent-jwks-([A-Za-z0-9]+)\.json$/i;
const AGENT_STATUS: Record<string, string> = { ACTIVE: "active", INACTIVE: "disabled", STAGED: "disabled" };
/** JWK members that only a private key has (RFC 7518 section 6). */
const PRIVATE_JWK = ["d", "p", "q", "dp", "dq", "qi", "k"];
/** `_links.self.href`; the API token reference spells the object `_link` in one place. */
const selfHref = (o: Obj) => {
  const l = isObj(o._links) ? o._links : isObj(o._link) ? o._link : {};
  return isObj(l.self) ? str(l.self.href) : "";
};
function kindOf(o: Obj): Kind | null {
  if (typeof o.client_id === "string" && typeof o.application_type === "string") return "client";
  if (typeof o.scopeId === "string" && typeof o.issuer === "string") return "grant";
  if (typeof o.eventType === "string" && typeof o.published === "string" && typeof o.uuid === "string") return "event";
  if (typeof o.id === "string" && typeof o.type === "string" && Array.isArray(o.grantedScopes)) return "integration";
  if (typeof o.id === "string" && (typeof o.tokenWindow === "string" || /\/api\/v1\/api-tokens\//.test(selfHref(o)))) return "token";
  if (typeof o.id === "string" && typeof o.status === "string" && isObj(o.profile) && typeof o.profile.name === "string" && /\/ai-agents\//.test(selfHref(o))) return "agent";
  if (typeof o.id === "string" && typeof o.kty === "string" && (o.use === "sig" || typeof o.kid === "string")) return "jwk";
  return null;
}

/**
 * A page is a JSON array (PowerShell can collapse a one-item page to its object). The AI agent
 * API wraps its lists in `{ data, _links }`; a page saved as the whole response is read the same.
 */
const docs = (doc: unknown): Obj[] | null => {
  const inner = isObj(doc) && Array.isArray(doc.data) && isObj(doc._links) ? doc.data : doc;
  // An org with no agents, or an agent with no keys, saves an empty list: no records, not an error.
  if (Array.isArray(inner) && inner.length === 0 && isObj(doc) && /\/workload-principals\/api\/v1\/ai-agents/.test(selfHref(doc))) return [];
  const list = Array.isArray(inner) ? inner : [inner];
  return list.length > 0 && list.every((o) => isObj(o) && kindOf(o) !== null) ? (list as Obj[]) : null;
};

/** ponytail: name-based access level; Okta's per-scope reference is the upgrade. */
function access(scope: string): Access {
  if (/^okta\.(roles|apps|clients|appGrants|apiTokens|authorizationServers|policies|idps|orgs)\.manage$/.test(scope)) return "admin";
  if (/\.manage$/.test(scope)) return "write";
  return /\.read$/.test(scope) ? "read" : "other";
}

const latest = (times: (string | null)[]) => times.filter((t): t is string => t !== null).sort().pop() ?? null;

function read(files: InputFile[], asOf: Date) {
  const all = files.flatMap((f) => (docs(readJson(f)) ?? []).map((o) => ({ file: f.name, o, kind: kindOf(o)! })));
  if (all.some((i) => i.kind === "integration" && "clientSecret" in i.o)) throw new InventoryError("an API service integration page holds a client secret; export the list only, and delete that file");
  const since = asOf.getTime() - OKTA_WINDOW_DAYS * DAY;
  const logFiles = [...new Set(all.filter((i) => i.kind === "event").map((i) => i.file))];
  const events = all
    .filter((i) => i.kind === "event")
    .map((i) => ({ ...i, at: isoTime(i.o.published, i.file)! }))
    // An event after asOf (the data time is the earliest any export file records) is still use.
    .filter((e) => Date.parse(e.at) >= since);
  // Client-credentials apps only: other OAuth apps act for people, and people are out of scope.
  const clients = all.filter((i) => i.kind === "client" && i.o.application_type === "service");

  const apps = clients.map(({ file, o: client }) => {
    const appId = str(client.client_id);
    const sources = new Set([file, ...logFiles]);
    const mine = events.filter((e) => isObj(e.o.actor) && (e.o.actor.id === appId || e.o.actor.alternateId === appId));
    const tokens = mine.filter((e) => TOKEN_EVENTS.has(str(e.o.eventType)) && (!isObj(e.o.outcome) || e.o.outcome.result === undefined || e.o.outcome.result === "SUCCESS"));
    const scopesOf = (e: (typeof tokens)[number]) => {
      const debug = isObj(e.o.debugContext) && isObj(e.o.debugContext.debugData) ? e.o.debugContext.debugData : {};
      return typeof debug.grantedScopes === "string" ? debug.grantedScopes.split(/[\s,]+/).filter(Boolean) : null;
    };
    // Scopes are judged only when the log is in the export and, if the app got tokens, every
    // token says which scopes it carried. A scope in no token can't have been used: every Okta
    // API call needs a token that carries it.
    const judged = logFiles.length > 0 && (mine.length === 0 || (tokens.length > 0 && tokens.every((e) => scopesOf(e) !== null)));
    const readOnly: string[] = [];

    const grants: Grant[] = all
      .filter((i) => i.kind === "grant" && i.o.clientId === appId && i.o.status === "ACTIVE")
      .map(({ file: grantFile, o: g }) => {
        sources.add(grantFile);
        const scope = str(g.scopeId);
        const issuer = str(g.issuer);
        const usedAt = latest(tokens.filter((e) => scopesOf(e)?.includes(scope)).map((e) => e.at));
        const writes = Object.hasOwn(OKTA_WRITE_EVENTS.prefixes, scope) ? OKTA_WRITE_EVENTS.prefixes[scope] : null;
        if (judged && usedAt && writes && !mine.some((e) => writes.some((p) => str(e.o.eventType).startsWith(p)))) readOnly.push(str(g.id));
        return {
          id: str(g.id),
          resource: /\/oauth2\//.test(issuer) ? `okta:${issuer}` : "okta:org",
          permission: scope,
          access: access(scope),
          grantedAt: isoTime(g.created, grantFile),
          ...(g.source === "ADMIN" ? { grantedBy: "admin consent" } : {}),
          ...(judged ? { lastUsedAt: usedAt, usageKnown: true, observationDays: OKTA_WINDOW_DAYS } : { usageKnown: false }),
        };
      });

    const identity: Identity = {
      id: `okta:app/${appId}`,
      kind: "service-account",
      platform: "okta",
      displayName: str(client.client_name) || appId,
      status: "active",
      // Unknown (absent) without a System Log; null when the log holds no event by the app.
      ...(logFiles.length ? { lastUsedAt: latest(mine.map((e) => e.at)) } : {}),
      grants,
    };
    return { identity, sources: [...sources].sort(), readOnly };
  });

  // An API token acts as the admin who made it, with that admin's roles, which aren't read here;
  // Okta records no last use, so the token's own usage grade is none.
  const tokens = all.filter((i) => i.kind === "token").map(({ file, o }) => {
    const created = isoTime(o.created, file);
    const identity: Identity = {
      id: `okta:api-token/${str(o.id)}`,
      kind: "api-key",
      platform: "okta",
      displayName: str(o.name) || str(o.tokenName) || str(o.id),
      owner: str(o.userId) ? { name: str(o.userId) } : null,
      // The list holds active tokens only.
      status: "active",
      createdAt: created,
      credentials: [{ id: str(o.id), type: "api-key", location: "platform", createdAt: created, expiresAt: isoTime(o.expiresAt, file) }],
      grants: [],
      usageLevel: "none",
    };
    return { identity, sources: [file], readOnly: [] as string[] };
  });
  // API service integrations (OIN apps an admin authorised with Okta management scopes): another
  // publisher's app. One that is also a listed service app is tagged there; the rest are listed.
  const byId = new Map(apps.map((a) => [a.identity.id.slice("okta:app/".length), a]));
  const integrations = all.filter((i) => i.kind === "integration").flatMap(({ file, o }) => {
    const id = str(o.id);
    const link = isObj(o._links) && isObj(o._links.client) ? str(o._links.client.href).split("/").pop() ?? "" : "";
    const tags = ["third-party", `integration:${str(o.type)}`, ...(str(o.name) ? [`publisher:${str(o.name)}`] : [])];
    const known = byId.get(id) ?? byId.get(link);
    if (known) {
      known.identity.tags = [...(known.identity.tags ?? []), ...tags];
      known.sources = [...new Set([...known.sources, file])].sort();
      return [];
    }
    const created = isoTime(o.createdAt, file);
    const identity: Identity = {
      id: `okta:app/${id}`,
      kind: "service-account",
      platform: "okta",
      displayName: str(o.name) || str(o.type) || id,
      // createdBy is the admin's user id, as for API tokens.
      owner: str(o.createdBy) ? { name: str(o.createdBy) } : null,
      status: "active",
      createdAt: created,
      grants: (o.grantedScopes as unknown[]).map(String).map((scope): Grant => ({ id: `${id}/${scope}`, resource: "okta:org", permission: scope, access: access(scope), grantedAt: created, usageKnown: false })),
      tags,
      usageLevel: "none",
    };
    return [{ identity, sources: [file], readOnly: [] as string[] }];
  });
  return [...apps, ...tokens, ...integrations, ...agents(all, [...apps, ...integrations])];
}

type Item = { file: string; o: Obj; kind: Kind };
type Read = { identity: Identity; sources: string[]; readOnly: string[] };

/**
 * Okta for AI Agents: each registered agent, with the public keys it signs token requests with
 * (ids and dates only). The agent records no owner and no use, so its owner is unknown (absent)
 * and its use grade none. Its sign-on app, when listed too, is `used-by` it.
 */
function agents(all: Item[], apps: Read[]): Read[] {
  const jwks = all.filter((i) => i.kind === "jwk");
  if (jwks.some((i) => PRIVATE_JWK.some((m) => m in i.o))) throw new InventoryError("an AI agent keys page holds a private key; export the key list only, and delete that file");
  const keysOf = new Map<string, Item[]>();
  for (const k of jwks) {
    const id = OKTA_AGENT_JWKS.exec(k.file)?.[1];
    if (!id) throw new InventoryError(`${k.file}: an AI agent's keys page is named ai-agent-jwks-<agent id>.json, so it says whose they are`);
    keysOf.set(id, [...(keysOf.get(id) ?? []), k]);
  }
  const byId = new Map(apps.map((a) => [a.identity.id, a]));
  return all.filter((i) => i.kind === "agent").map(({ file, o }) => {
    const id = str(o.id);
    const status = str(o.status);
    const keys = keysOf.get(id) ?? [];
    // signOnProvider replaces the deprecated appId.
    const app = (isObj(o.signOnProvider) && str(o.signOnProvider.appInstanceId)) || str(o.appId);
    const created = isoTime(o.created, file);
    const identity: Identity = {
      id: `okta:ai-agent/${id}`,
      kind: "ai-agent",
      platform: "okta",
      displayName: str((o.profile as Obj).name) || id,
      // A STAGED agent was registered and never activated, so it can't get a token yet.
      status: AGENT_STATUS[status] ?? "unknown",
      ...(created ? { createdAt: created } : {}),
      // An inactive key can't sign a token request. The key material (n, e, x, y) isn't copied.
      credentials: keys.filter((k) => k.o.status !== "INACTIVE").map(({ file: kf, o: k }) => {
        const at = isoTime(k.created, kf);
        return { id: `jwk/${str(k.id)}`, type: "other", location: "platform", ...(at ? { createdAt: at } : {}) };
      }),
      grants: [],
      tags: ["okta-ai-agent", ...(status === "STAGED" ? ["staged"] : []), ...(str(o.source) ? [`registered:${str(o.source).toLowerCase()}`] : []), ...(app ? [`sign-on-app:${app}`] : [])],
      usageLevel: "none",
    };
    const signOn = byId.get(`okta:app/${app}`);
    if (signOn) signOn.identity.links = [...(signOn.identity.links ?? []), { rel: "used-by", target: identity.id }];
    return { identity, sources: [...new Set([file, ...keys.map((k) => k.file)])].sort(), readOnly: [] };
  });
}

export const oktaMapper: Mapper = {
  name: "okta",
  accepts: (doc) => docs(doc) !== null,
  parse: (files, asOf = new Date()) => read(files, asOf).map((r) => r.identity),
  notes(files, asOf = new Date()): SourceNotes {
    const apps = read(files, asOf);
    const readOnly = apps.filter((a) => a.readOnly.length);
    return {
      sources: Object.fromEntries(apps.map((a) => [a.identity.id, a.sources])),
      ...(readOnly.length ? { oktaReadOnly: Object.fromEntries(readOnly.map((a) => [a.identity.id, a.readOnly])) } : {}),
    };
  },
};
