// SailPoint Identity Security Cloud import: v2025 list pages, as the API returns them (bare
// arrays), one file per page:
//   accounts-<n>.json                     GET /v2025/accounts
//   entitlements-<accountId>[-<n>].json   GET /v2025/accounts/{id}/entitlements (the page names its account)
//   owners-<n>.json                       GET /v2025/identities, the machine accounts' owners (optional)
// Shapes from SailPoint's public OpenAPI specs (github.com/sailpoint-oss/api-specs, idn/v2025:
// schemas/Account.yaml, Entitlement.yaml, Identity.yaml; read 2026-12-10).
//
// Only accounts ISC has classified as machine (`isMachine: true`), or that it recommends as machine
// or agent (`recommendation.type`, tagged `unclassified` and `recommended:<type>/<method>`), become
// identities; the rest are people and are dropped unread. The owner is `ownerIdentity`, which ISC keeps for machine
// accounts; an owner whose identity is TERMINATED, DEACTIVATED or DISABLED is a leaver. Each
// entitlement is a grant, `admin` when ISC marks it privileged. ISC's list keeps no record of use.
// Keys: the native identity when it is a DN or SID, and the directory's own objectSid,
// distinguishedName and userPrincipalName when the source aggregates them.
import { correlationKey } from "../correlate.ts";
import { InventoryError, isoTime, readJson } from "../json.ts";
import type { Mapper } from "../mapper.ts";
import type { Grant, Identity, InputFile } from "../types.ts";

type Obj = Record<string, unknown>;
/** `MACHINE/DISCOVERY` when ISC recommends the account as machine or agent, else null. */
const recommended = (a: Obj): string | null => {
  const r = a.recommendation;
  return r && typeof r === "object" && ["MACHINE", "AGENT"].includes(String((r as Obj).type)) ? `${String((r as Obj).type)}/${String((r as Obj).method)}` : null;
};
/** A machine account, or one ISC recommends as machine or agent. */
const nonHuman = (a: Obj) => a.isMachine === true || recommended(a) !== null;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : "");

const isAccount = (o: unknown) => isObj(o) && typeof o.id === "string" && typeof o.sourceId === "string" && typeof o.nativeIdentity === "string";
const isEntitlement = (o: unknown) => isObj(o) && typeof o.id === "string" && typeof o.attribute === "string" && "value" in o;
const isOwner = (o: unknown) => isObj(o) && typeof o.id === "string" && ("identityStatus" in o || "emailAddress" in o);
const ENTITLEMENTS = /^entitlements-([A-Za-z0-9]+)(?:-\d+)?\.json$/i;
const LEFT = new Set(["TERMINATED", "DEACTIVATED", "DISABLED"]);

/** A page and what it holds; an empty page holds nothing. */
function kindOf(doc: unknown): "accounts" | "entitlements" | "owners" | "empty" | null {
  if (!Array.isArray(doc)) return null;
  if (doc.length === 0) return "empty";
  return doc.every(isAccount) ? "accounts" : doc.every(isEntitlement) ? "entitlements" : doc.every(isOwner) ? "owners" : null;
}

function keysOf(a: Obj): string[] {
  const attrs = isObj(a.attributes) ? a.attributes : {};
  const native = str(a.nativeIdentity);
  const keys = [
    /^S-1-/i.test(native) ? correlationKey("sid", native) : /(^|,)\s*DC=/i.test(native) ? correlationKey("dn", native) : null,
    correlationKey("dn", str(attrs.distinguishedName)),
    correlationKey("sid", str(attrs.objectSid)),
    correlationKey("upn", str(attrs.userPrincipalName)),
  ];
  return [...new Set(keys.filter((k): k is string => k !== null))];
}

function read(files: InputFile[]): Identity[] {
  const accounts: { a: Obj; file: string }[] = [];
  const grants = new Map<string, Grant[]>();
  const owners = new Map<string, Obj>();
  for (const f of files) {
    const doc = readJson(f) as Obj[];
    const kind = kindOf(doc);
    if (kind === "accounts") accounts.push(...doc.map((a) => ({ a, file: f.name })));
    else if (kind === "owners") for (const o of doc) owners.set(str(o.id), o);
    else if (kind === "entitlements") {
      const account = ENTITLEMENTS.exec(f.name)?.[1];
      if (!account) throw new InventoryError(`${f.name}: an entitlements page is named entitlements-<accountId>.json, so it says whose they are`);
      grants.set(account, [...(grants.get(account) ?? []), ...doc.map((e): Grant => ({
        id: `entitlement/${str(e.id)}`,
        resource: `sailpoint:${str(isObj(e.source) ? e.source.name : "") || "source"}/${str(e.name) || String(e.value)}`,
        permission: str(e.attribute),
        ...(e.privileged === true && { access: "admin" as const }),
        usageKnown: false,
      }))]);
    }
  }
  return accounts.filter(({ a }) => nonHuman(a)).map(({ a, file }): Identity => {
    const rec = recommended(a);
    const ref = isObj(a.ownerIdentity) ? a.ownerIdentity : null;
    const o = ref ? owners.get(str(ref.id)) : undefined;
    const email = str(o?.emailAddress);
    const owner = ref && (str(ref.name) || str(o?.name))
      ? {
          name: str(ref.name) || str(o?.name),
          ...(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && { email }),
          ...(LEFT.has(str(o?.identityStatus)) && { active: false }),
        }
      : null;
    const keys = keysOf(a);
    return {
      id: `sailpoint:${str(a.id)}`, // no "account/": with it, a 32-hex id is 40 characters, the shape of an AWS secret key
      kind: "service-account",
      platform: "sailpoint",
      displayName: str(a.name) || str(a.nativeIdentity),
      status: a.disabled === true ? "disabled" : "active",
      owner,
      ...(a.created ? { createdAt: isoTime(a.created, file) } : {}),
      grants: grants.get(str(a.id)) ?? [],
      tags: [`source:${str(a.sourceName) || str(a.sourceId)}`, ...(a.locked === true ? ["locked"] : []), ...(a.uncorrelated === true ? ["uncorrelated"] : []),
        ...(a.isMachine !== true && rec ? ["unclassified", `recommended:${rec}`] : [])],
      ...(keys.length && { correlationKeys: keys }),
      usageLevel: "none",
    };
  });
}

export const sailpointMapper: Mapper = {
  name: "sailpoint",
  accepts: (doc) => kindOf(doc) !== null,
  parse: (files) => read(files),
};
