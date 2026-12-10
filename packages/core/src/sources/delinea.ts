// Delinea Secret Server import: secret summaries and each secret's permissions, as the REST API
// returns them, one file per page:
//   secrets-<n>.json                    GET /api/v2/secrets?take=&skip=          ({ records, hasNext, … })
//   secret-permissions-<secretId>.json  GET /api/v1/secret-permissions?filter.secretId=  ({ records, … })
// Shapes from Delinea's Secret Server OpenAPI spec 11.7.2 (SecretSummary, SecretPermissionModel;
// github.com/DelineaXPM/delinea-mcp docs/delinea-secret-server-openapi-spec.json, read 2026-12-10).
//
// A summary carries no secret value, and no username, domain or machine either: those are items,
// returned only with the full secret, which is never read. So each secret becomes a privileged
// account named by the secret, with no key to link it to a directory record. Its credential says
// whether Secret Server rotates it. Its owner is the user holding the Owner role on it, when the
// permissions page is in the export and the secret doesn't inherit its folder's. The summary's
// `lastAccessed` is the calling user's own last view, so it isn't read as use; `extendedFields`
// (template fields an admin exposed) is never kept. A page with an item value or a password
// field is refused.
import { InventoryError, isoTime, readJson } from "../json.ts";
import type { Mapper } from "../mapper.ts";
import type { Identity, InputFile } from "../types.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const records = (doc: unknown) => (isObj(doc) && Array.isArray(doc.records) && doc.records.every(isObj) ? (doc.records as Obj[]) : null);

const PERMISSIONS = /^secret-permissions-(\d+)\.json$/i;
const SECRET_FIELD = /^(items|itemValue|password|value|privateKey|passphrase|backupCodes|key)$/i;

type Kind = "secrets" | "permissions" | "empty";
function kindOf(doc: unknown): Kind | null {
  const list = records(doc);
  if (!list) return null;
  if (list.length === 0) return "empty";
  if (list.every((r) => "secretTemplateId" in r && "name" in r && "id" in r)) return "secrets";
  if (list.every((r) => "secretAccessRoleName" in r && "secretId" in r)) return "permissions";
  return null;
}

function read(files: InputFile[]): Identity[] {
  const owners = new Map<string, string>();
  const secrets: { s: Obj; file: string }[] = [];
  for (const f of files) {
    const doc = readJson(f);
    const kind = kindOf(doc);
    const list = records(doc) ?? [];
    if (list.some((r) => Object.keys(r).some((k) => SECRET_FIELD.test(k)))) {
      throw new InventoryError(`${f.name}: a page holds a secret's items or a password; export secret summaries and permissions only, and delete this file`);
    }
    if (kind === "secrets") secrets.push(...list.map((s) => ({ s, file: f.name })));
    else if (kind === "permissions") {
      const id = PERMISSIONS.exec(f.name)?.[1];
      if (!id) throw new InventoryError(`${f.name}: a permissions page is named secret-permissions-<secretId>.json, so it says whose they are`);
      const owner = list.find((p) => p.secretAccessRoleName === "Owner" && str(p.userName));
      if (owner && !owners.has(id)) owners.set(id, str(owner.knownAs) || str(owner.userName));
    }
  }
  return secrets.map(({ s, file }): Identity => {
    const id = str(s.id);
    const owner = s.inheritsPermissions === true ? undefined : owners.get(id);
    const created = typeof s.createDate === "string" && s.createDate ? isoTime(s.createDate, file) : undefined;
    const heartbeat = str(s.lastHeartBeatStatus);
    return {
      id: `delinea:secret/${id}`,
      kind: "privileged-account",
      platform: "delinea",
      displayName: str(s.name) || `secret ${id}`,
      status: s.active === false ? "disabled" : "active",
      ...(owner !== undefined && { owner: { name: owner } }),
      ...(created && { createdAt: created }),
      credentials: [{ id: `secret/${id}`, type: "password", location: "vault", managedBy: "delinea", rotationPolicy: s.autoChangeEnabled === true ? "auto" : "manual" }],
      grants: [],
      tags: [
        `template:${str(s.secretTemplateName) || str(s.secretTemplateId)}`,
        ...(str(s.folderPath) ? [`folder:${str(s.folderPath)}`] : []),
        ...(heartbeat && heartbeat !== "Success" ? [`heartbeat:${heartbeat}`] : []),
        ...(s.isOutOfSync === true ? ["out-of-sync"] : []),
        ...(s.checkedOut === true ? ["checked-out"] : []),
      ],
      usageLevel: "none",
    };
  });
}

export const delineaMapper: Mapper = {
  name: "delinea",
  accepts: (doc) => kindOf(doc) !== null,
  parse: (files) => read(files),
};
