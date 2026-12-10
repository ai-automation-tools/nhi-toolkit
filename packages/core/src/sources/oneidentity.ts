// One Identity Manager import: Application Server REST collection reads, one file per page, as
//   GET /AppServer/api/entities/{table}?loadType=Slim&noUrls=true&displayColumns=...&limit=&offset=
// returns them: a bare array of { values: { <column>: <value> } } (a `uri` per entry without
// noUrls). Tables are told apart by their key columns: Person, ADSAccount, ADSGroup and
// ADSAccountInADSGroup. Shapes from the REST API Reference Guide 9.2 and the Active Directory and
// Base Module guides 10.0 (archived on web.archive.org, read 2026-12-10).
//
// Non-human: a Person whose IdentityType is Service or Machine, and an ADSAccount whose
// IdentityType is Service or that belongs to such a Person. Each becomes a service account
// governed here: its owner is the Person's manager (UID_PersonHead), marked as having left when
// that manager is inactive; an AD account carries its group memberships in effect as grants, its
// last logon, and dn/sid/upn keys so a directory or vault record of the same account links to it.
// Password columns are never read; a page holding one is refused.
import { correlationKey } from "../correlate.ts";
import { InventoryError, isoTime, readJson } from "../json.ts";
import type { Mapper } from "../mapper.ts";
import type { Grant, Identity, InputFile, Owner } from "../types.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const rows = (doc: unknown) => (Array.isArray(doc) && doc.every((e) => isObj(e) && isObj(e.values)) ? doc.map((e) => (e as Obj).values as Obj) : null);

type Kind = "person" | "account" | "group" | "membership" | "empty";
function kindOf(doc: unknown): Kind | null {
  const list = rows(doc);
  if (!list) return null;
  if (list.length === 0) return "empty";
  const has = (k: string) => list.every((v) => k in v);
  if (has("UID_ADSAccount") && has("UID_ADSGroup")) return "membership";
  if (has("UID_ADSAccount")) return "account";
  if (has("UID_ADSGroup")) return "group";
  if (has("UID_Person")) return "person";
  return null;
}

const NON_HUMAN = /^(service|machine)/i;
const SECRET_COLUMN = /password|passcode|salt/i;
/** ponytail: an AD group graded admin from its name; the group's own rights in AD are the upgrade. */
const groupAccess = (name: string) => (/admin|operators|owners/i.test(name) ? "admin" : "other");
const time = (v: unknown, file: string) => (typeof v === "string" && v && !v.startsWith("0001-") ? isoTime(v, file) : undefined);

function read(files: InputFile[]): Identity[] {
  const people = new Map<string, Obj>();
  const accounts: { v: Obj; file: string }[] = [];
  const groups = new Map<string, Obj>();
  const members = new Map<string, Obj[]>();
  for (const f of files) {
    const doc = readJson(f);
    const kind = kindOf(doc);
    const list = rows(doc) ?? [];
    if (list.some((v) => Object.keys(v).some((k) => SECRET_COLUMN.test(k)))) {
      throw new InventoryError(`${f.name}: a page holds a password column; read with displayColumns that name no password, and delete this file`);
    }
    for (const v of list) {
      if (kind === "person") people.set(str(v.UID_Person), v);
      if (kind === "account") accounts.push({ v, file: f.name });
      if (kind === "group") groups.set(str(v.UID_ADSGroup), v);
      if (kind === "membership" && v.XIsInEffect !== false) members.set(str(v.UID_ADSAccount), [...(members.get(str(v.UID_ADSAccount)) ?? []), v]);
    }
  }
  const ownerOf = (person: Obj | undefined): Owner | null => {
    const head = person && people.get(str(person.UID_PersonHead));
    if (!head) return null;
    const name = str(head.InternalName) || [str(head.FirstName), str(head.LastName)].filter(Boolean).join(" ") || str(head.CentralAccount);
    return { ...(name && { name }), ...(str(head.DefaultEMailAddress) && { email: str(head.DefaultEMailAddress) }), active: head.IsInActive !== true };
  };
  const out: Identity[] = [];
  const nonHuman = new Set([...people.values()].filter((p) => NON_HUMAN.test(str(p.IdentityType))).map((p) => str(p.UID_Person)));
  const covered = new Set<string>();
  for (const { v, file } of accounts) {
    const person = people.get(str(v.UID_Person));
    if (!NON_HUMAN.test(str(v.IdentityType)) && !nonHuman.has(str(v.UID_Person))) continue;
    if (person) covered.add(str(person.UID_Person));
    const keys = [correlationKey("dn", str(v.DistinguishedName)), correlationKey("sid", str(v.ObjectSID) || str(v.ObjectSid)), correlationKey("upn", str(v.UserPrincipalName))].filter((k): k is string => k !== null);
    const logon = time(v.LastLogon, file);
    out.push({
      id: `one-identity-manager:account/${str(v.UID_ADSAccount)}`,
      kind: v.IsPrivilegedAccount === true ? "privileged-account" : "service-account",
      platform: "one-identity-manager",
      displayName: str(v.SAMAccountName) || str(v.cn) || str(v.CN) || str(v.UID_ADSAccount),
      owner: ownerOf(person),
      status: v.AccountDisabled === true ? "disabled" : "active",
      ...(time(v.XDateInserted, file) && { createdAt: time(v.XDateInserted, file) }),
      ...("LastLogon" in v && { lastUsedAt: logon ?? null }),
      grants: (members.get(str(v.UID_ADSAccount)) ?? []).map((m): Grant => {
        const g = groups.get(str(m.UID_ADSGroup)) ?? {};
        const name = str(g.cn) || str(g.CN) || str(m.UID_ADSGroup);
        return { id: `group/${str(m.UID_ADSGroup)}`, resource: "ad", permission: `group:${name}`, access: groupAccess(name), usageKnown: false };
      }),
      tags: [`identity-type:${str(v.IdentityType) || str(person?.IdentityType)}`],
      ...(keys.length && { correlationKeys: keys }),
      usageLevel: "LastLogon" in v ? "per-identity" : "none",
    });
  }
  // A non-human Person with no account in the export still says who owns it.
  for (const id of nonHuman) {
    if (covered.has(id)) continue;
    const p = people.get(id)!;
    out.push({
      id: `one-identity-manager:person/${id}`,
      kind: "service-account",
      platform: "one-identity-manager",
      displayName: str(p.InternalName) || str(p.CentralAccount) || id,
      owner: ownerOf(p),
      status: p.IsInActive === true ? "disabled" : "active",
      grants: [],
      tags: [`identity-type:${str(p.IdentityType)}`],
      usageLevel: "none",
    });
  }
  return out;
}

export const oneIdentityManagerMapper: Mapper = {
  name: "one-identity-manager",
  accepts: (doc) => kindOf(doc) !== null,
  parse: (files) => read(files),
};
