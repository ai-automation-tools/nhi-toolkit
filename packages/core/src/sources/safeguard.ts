// One Identity Safeguard for Privileged Passwords import: web API v4 pages, plain JSON arrays as
// the appliance returns them, one file per page:
//   asset-accounts-<n>.json              GET service/core/v4/AssetAccounts
//   a2a-registrations-<n>.json           GET service/core/v4/A2ARegistrations
//   retrievable-accounts-<reg>-<n>.json  GET service/core/v4/A2ARegistrations/<reg>/RetrievableAccounts
//                                        ?fields=AccountId,AccountName,Asset,DomainName,AccountType,AccountDisabled
// Shapes from One Identity's public safeguard-ps module (github.com/OneIdentity/safeguard-ps,
// src/reports.psm1, a2a.psm1, grouptag-utilities.psm1; read 2026-12-10). A RetrievableAccounts
// page fetched without the `fields=` allowlist can carry the registration's live ApiKey: such a
// page is refused, never read.
//
// Every vaulted account becomes an identity (a service account when Safeguard marks it one, else a
// privileged account) with exact correlation keys: `pam:<asset>/<account>`, its `dn:` and `sid:`.
// An A2A registration is the application that retrieves passwords: a workload whose grants are the
// accounts it may retrieve, and each of those accounts is `used-by` it. Safeguard keeps no owner
// and, in these pages, no record of use.
import { InventoryError, isoTime, readJson } from "../json.ts";
import type { Mapper } from "../mapper.ts";
import type { Credential, Grant, Identity, InputFile } from "../types.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

type Kind = "account" | "registration" | "retrievable";
function kindOf(o: Obj): Kind | null {
  if ("AppName" in o && "CertificateUserId" in o) return "registration";
  if ("AccountId" in o && "AccountName" in o) return "retrievable";
  if ("Name" in o && isObj(o.Asset) && ("HasPassword" in o || "IsServiceAccount" in o || "TaskProperties" in o || "DistinguishedName" in o)) return "account";
  return null;
}

const items = (doc: unknown): Obj[] | null =>
  Array.isArray(doc) && doc.every((o) => isObj(o) && kindOf(o) !== null) ? (doc as Obj[]) : null;

const REG_FILE = /^retrievable-accounts-([A-Za-z0-9-]+)-\d+\.json$/;

/** The exact key for a vaulted account: asset and account names, lower-case. */
export const pamKey = (asset: string, account: string) => `pam:${asset.toLowerCase()}/${account.toLowerCase()}`;

function read(files: InputFile[]): Identity[] {
  const all = files.flatMap((f) => {
    const list = items(readJson(f)) ?? [];
    for (const o of list) {
      if (Object.keys(o).some((k) => k.toLowerCase() === "apikey")) {
        throw new InventoryError(`${f.name}: holds an ApiKey, a live credential; fetch RetrievableAccounts with a fields= allowlist and delete this file`);
      }
    }
    return list.map((o) => ({ file: f.name, o, kind: kindOf(o)! }));
  });
  const of = (k: Kind) => all.filter((i) => i.kind === k);

  const usedBy = new Map<string, string[]>();
  const workloads: Identity[] = of("registration").map(({ o: r }) => {
    const id = `safeguard:a2a/${str(r.Id)}`;
    const grants: Grant[] = [];
    for (const { file, o: a } of of("retrievable")) {
      if (REG_FILE.exec(file)?.[1] !== str(r.Id)) continue;
      const asset = isObj(a.Asset) ? str(a.Asset.Name) : str(a.AssetName);
      grants.push({
        id: `retrievable/${str(a.AccountId)}`,
        resource: pamKey(asset, str(a.AccountName)),
        permission: "password-retrieval",
        access: "admin",
        usageKnown: false,
      });
      usedBy.set(str(a.AccountId), [...(usedBy.get(str(a.AccountId)) ?? []), id]);
    }
    // The certificate user, not its thumbprint: 40 hex characters read as a secret to the sync's scan.
    const certUser = str(r.CertificateUserId);
    return {
      id,
      kind: "workload",
      platform: "safeguard",
      displayName: str(r.AppName) || str(r.Id),
      status: r.Disabled === true ? "disabled" : "active",
      ...(certUser && { credentials: [{ id: `certificate-user/${certUser}`, type: "certificate", location: "platform" } satisfies Credential] }),
      grants,
      usageLevel: "none",
    };
  });

  const accounts: Identity[] = of("account").map(({ file, o: a }) => {
    const asset = isObj(a.Asset) ? a.Asset : {};
    const name = str(a.Name);
    const domain = str(a.DomainName);
    const task = isObj(a.TaskProperties) ? a.TaskProperties : {};
    const rotatedAt = isoTime(task.LastSuccessPasswordChangeDate, file);
    const credentials: Credential[] = [
      ...(a.HasPassword !== false ? [{ id: `password/${str(a.Id)}`, type: "password" as const, location: "vault" as const, managedBy: "safeguard", ...(rotatedAt && { rotatedAt }) }] : []),
      ...(a.HasSshKey === true ? [{ id: `ssh-key/${str(a.Id)}`, type: "ssh-key" as const, location: "vault" as const, managedBy: "safeguard" }] : []),
    ];
    const keys = [
      pamKey(str(asset.Name), name),
      ...(str(a.DistinguishedName) ? [`dn:${str(a.DistinguishedName).toLowerCase()}`] : []),
      ...(/^S-1-[0-9-]+$/i.test(str(a.ObjectSid)) ? [`sid:${str(a.ObjectSid).toUpperCase()}`] : []),
    ];
    const users = usedBy.get(str(a.Id)) ?? [];
    return {
      id: `safeguard:account/${str(a.Id)}`,
      kind: a.IsServiceAccount === true ? "service-account" : "privileged-account",
      platform: "safeguard",
      displayName: domain ? `${domain}\\${name}` : `${str(asset.Name)}/${name}`,
      status: a.Disabled === true ? "disabled" : "active",
      ...(credentials.length && { credentials }),
      grants: [],
      correlationKeys: keys,
      ...(users.length && { links: users.map((target) => ({ rel: "used-by" as const, target })) }),
      usageLevel: "none",
    };
  });
  return [...accounts, ...workloads];
}

export const safeguardMapper: Mapper = {
  name: "safeguard",
  accepts: (doc) => items(doc) !== null,
  parse: (files) => read(files),
};
