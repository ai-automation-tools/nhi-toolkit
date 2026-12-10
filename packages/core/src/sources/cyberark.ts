// CyberArk Privilege Cloud import: Gen 2 `GET /PasswordVault/API/Accounts` list pages, as the
// service returns them ({ value, count, nextLink }), one file per page:
//   accounts-<n>.json
// Shapes from CyberArk's public ark-sdk-python (github.com/cyberark/ark-sdk-python,
// models/services/pcloud/accounts/ark_pcloud_account.py and services/pcloud/accounts/
// ark_pcloud_accounts_service.py; read 2026-12-10): times are Unix epoch seconds, and an account
// in the list carries no secret. A page whose items hold a `password`, `secret` or `content`
// field is refused, never read.
//
// Every vaulted account becomes a privileged account with the exact key `pam:<address>/<userName>`
// and its Safe as a tag. Its credential says whether the CPM manages it. Privilege Cloud keeps no
// owner on an account, and the list holds no record of use (check-outs are activities, not read
// here). secretManagement.lastModifiedTime is when the management settings last changed, not a
// rotation, so it isn't read.
import { isoTime, readJson, InventoryError } from "../json.ts";
import type { Mapper } from "../mapper.ts";
import type { Credential, Identity, InputFile } from "../types.ts";
import { pamKey } from "./safeguard.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

const isAccount = (o: unknown): o is Obj => isObj(o) && typeof o.id === "string" && typeof o.safeName === "string" && ("userName" in o || "platformId" in o);
const SECRET_FIELD = /^(password|secret|secretValue|content)$/i;

/** A list page: `{ value: [accounts] }`. An empty page is accepted, and holds nothing. */
const accounts = (doc: unknown): Obj[] | null =>
  isObj(doc) && Array.isArray(doc.value) && doc.value.every(isAccount) ? (doc.value as Obj[]) : null;

/** Epoch seconds (the API) or ISO text (an export that converted them). */
const epochTime = (v: unknown, file: string) => (typeof v === "number" ? new Date(v * 1000).toISOString() : isoTime(v, file));

function read(files: InputFile[]): Identity[] {
  return files.flatMap((f) => {
    const list = accounts(readJson(f)) ?? [];
    if (list.some((a) => Object.keys(a).some((k) => SECRET_FIELD.test(k)))) {
      throw new InventoryError(`${f.name}: an account holds a secret value; export the Accounts list only, and delete this file`);
    }
    return list.map((a): Identity => {
      const sm = isObj(a.secretManagement) ? a.secretManagement : {};
      const auto = sm.automaticManagementEnabled === true;
      const reason = str(sm.manualManagementReason);
      const credential: Credential = {
        id: `${str(a.secretType) || "password"}/${str(a.id)}`,
        type: a.secretType === "key" ? "ssh-key" : "password",
        location: "vault",
        managedBy: "cyberark",
        rotationPolicy: auto ? "cpm" : reason ? `manual: ${reason}` : "manual",
      };
      const address = str(a.address);
      const user = str(a.userName);
      const createdAt = epochTime(a.createdTime, f.name);
      return {
        id: `cyberark:account/${str(a.id)}`,
        kind: "privileged-account",
        platform: "cyberark",
        displayName: address && user ? `${address}/${user}` : str(a.name) || str(a.id),
        status: "active",
        ...(createdAt && { createdAt }),
        credentials: [credential],
        grants: [],
        tags: [`safe:${str(a.safeName)}`, ...(a.platformId ? [`platform:${str(a.platformId)}`] : [])],
        correlationKeys: address && user ? [pamKey(address, user)] : [],
        usageLevel: "none",
      };
    });
  });
}

export const cyberarkMapper: Mapper = {
  name: "cyberark",
  accepts: (doc) => accounts(doc) !== null,
  parse: (files) => read(files),
};
