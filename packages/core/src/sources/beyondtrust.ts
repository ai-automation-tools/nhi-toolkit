// BeyondTrust Password Safe import: managed systems and their managed accounts, as the public API
// v3 returns them, one file per page:
//   managed-systems-<n>.json               GET /ManagedSystems?limit=&offset=   ({ TotalCount, Data })
//   managed-accounts-<ManagedSystemID>.json  GET /ManagedSystems/{id}/ManagedAccounts  (a bare array)
// Shapes from docs.beyondtrust.com/bips/reference (get-api-public-v3-managedsystems,
// get-api-public-v3-managedsystems-managedsystemid-managedaccounts; read 2026-12-10). The
// account model holds no secret; a page with a password or credential field is refused.
//
// Every managed account becomes a privileged account with the exact key `pam:<system>/<account>`
// (and its `dn:` and `upn:` when the account has them), so a directory record of the same account
// links to it as `vaulted-by`. Its credential says whether Password Safe rotates it, how often,
// and when it last changed. Password Safe keeps no owner on an account and the list records no
// use; Description and ReleaseNotificationEmail aren't read.
import { correlationKey } from "../correlate.ts";
import { InventoryError, isoTime, readJson } from "../json.ts";
import type { Mapper } from "../mapper.ts";
import type { Identity, InputFile } from "../types.ts";
import { pamKey } from "./safeguard.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

const ACCOUNTS = /^managed-accounts-(\d+)\.json$/i;
const SECRET_FIELD = /^(password|credentials?|secret|privatekey|passphrase)$/i;
const isSystem = (o: unknown) => isObj(o) && "ManagedSystemID" in o && ("SystemName" in o || "HostName" in o || "DnsName" in o);
const isAccount = (o: unknown) => isObj(o) && "ManagedAccountID" in o && "AccountName" in o;

type Kind = "systems" | "accounts" | "empty";
function kindOf(doc: unknown): Kind | null {
  if (isObj(doc) && Array.isArray(doc.Data) && "TotalCount" in doc) return doc.Data.every(isSystem) ? "systems" : null;
  if (!Array.isArray(doc)) return null;
  if (doc.length === 0) return "empty";
  if (doc.every(isSystem)) return "systems";
  return doc.every(isAccount) ? "accounts" : null;
}

const time = (v: unknown, file: string) => (typeof v === "string" && v ? isoTime(v, file) : undefined);

function account(a: Obj, system: Obj | undefined, file: string): Identity {
  const host = str(system?.DnsName) || str(system?.SystemName) || str(system?.HostName) || `system-${str(a.ManagedSystemID)}`;
  const name = str(a.AccountName);
  const auto = a.AutoManagementFlag === true;
  const days = Number(a.ChangeFrequencyDays);
  const rotatedAt = time(a.LastChangeDate, file);
  const keys = [pamKey(host, name), correlationKey("dn", str(a.DistinguishedName)), correlationKey("upn", str(a.UserPrincipalName))].filter((k): k is string => !!k);
  return {
    id: `beyondtrust:account/${str(a.ManagedAccountID)}`,
    kind: "privileged-account",
    platform: "beyondtrust",
    displayName: `${host}/${a.DomainName ? `${str(a.DomainName)}\\` : ""}${name}`,
    status: "active",
    credentials: [{
      id: `password/${str(a.ManagedAccountID)}`, type: "password", location: "vault", managedBy: "beyondtrust",
      rotationPolicy: auto ? (a.ChangeFrequencyType === "xdays" && days > 0 ? `auto: every ${days} days` : `auto: ${str(a.ChangeFrequencyType) || "scheduled"}`) : "manual",
      ...(rotatedAt && { rotatedAt }),
    }],
    grants: [],
    tags: [`system:${str(system?.SystemName) || host}`, ...(a.WorkgroupID != null ? [`workgroup:${str(a.WorkgroupID)}`] : []), ...(a.ApiEnabled === true ? ["api-enabled"] : [])],
    correlationKeys: [...new Set(keys)],
    usageLevel: "none",
  };
}

function read(files: InputFile[]): Identity[] {
  const pages = files.map((f) => ({ f, doc: readJson(f) })).map((p) => ({ ...p, kind: kindOf(p.doc) }));
  const systems = new Map<string, Obj>();
  for (const { f, doc, kind } of pages) {
    const rows = kind === "systems" ? (Array.isArray(doc) ? doc : (doc as Obj).Data as unknown[]) : kind === "accounts" ? (doc as unknown[]) : [];
    if (rows.some((r) => isObj(r) && Object.keys(r).some((k) => SECRET_FIELD.test(k)))) {
      throw new InventoryError(`${f.name}: a page holds a password or credential; export ManagedSystems and ManagedAccounts only, and delete this file`);
    }
    if (kind === "systems") for (const s of rows.filter(isObj)) systems.set(str(s.ManagedSystemID), s);
  }
  return pages.flatMap(({ f, doc, kind }) => {
    if (kind !== "accounts") return [];
    const id = ACCOUNTS.exec(f.name)?.[1];
    if (!id) throw new InventoryError(`${f.name}: a managed-accounts page is named managed-accounts-<ManagedSystemID>.json, so it says whose they are`);
    return (doc as Obj[]).map((a) => account(a, systems.get(str(a.ManagedSystemID) || id), f.name));
  });
}

export const beyondtrustMapper: Mapper = {
  name: "beyondtrust",
  accepts: (doc) => kindOf(doc) !== null,
  parse: (files) => read(files),
};
