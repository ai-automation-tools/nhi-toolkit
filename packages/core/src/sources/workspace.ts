// Google Workspace import: the third-party OAuth apps users have granted access to, their scopes,
// app-specific passwords, and each app's last call, as the Admin SDK returns them:
//   tokens-<n>.json          GET admin/directory/v1/users/{userKey}/tokens  ({ items: [...] })
//   asps-<n>.json            GET admin/directory/v1/users/{userKey}/asps    ({ items: [...] })
//   token-activity-<n>.json  GET admin/reports/v1/activity/users/all/applications/token ({ items: [...] })
// Shapes from developers.google.com/workspace/admin (directory/reference/rest/v1/tokens, …/asps,
// reports/v1/appendix/activity/token; read 2026-12-10). Each token and ASP names its userKey.
//
// Every OAuth client becomes one third-party app (Workspace keeps no org-wide app list, so the
// per-user grants are folded by clientId) with the union of the scopes users granted it as grants.
// Its last use is the latest Reports `activity` event for its client_id, when the export holds
// the token activity log (kept about six months). An app-specific password is a static password a
// person made for an app that can't sign in with OAuth: each becomes an api-key identity owned by
// that person, with its own last use. Domain-wide delegation grants have no API and aren't read.
import { InventoryError, isoTime, readJson } from "../json.ts";
import type { Mapper } from "../mapper.ts";
import type { Access, Grant, Identity, InputFile } from "../types.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const items = (doc: unknown) => (isObj(doc) && Array.isArray(doc.items) && doc.items.every(isObj) ? (doc.items as Obj[]) : null);

type Kind = "tokens" | "asps" | "activity" | "empty";
function kindOf(doc: unknown): Kind | null {
  const list = items(doc);
  const k = isObj(doc) ? str(doc.kind) : "";
  if (k === "admin#directory#tokenList") return "tokens";
  if (k === "admin#directory#asps") return "asps";
  if (k === "admin#reports#activities") return "activity";
  if (!list) return null;
  if (list.length === 0) return "empty";
  if (list.every((t) => typeof t.clientId === "string" && Array.isArray(t.scopes))) return "tokens";
  if (list.every((a) => "codeId" in a && "userKey" in a)) return "asps";
  if (list.every((e) => isObj(e.id) && Array.isArray(e.events))) return "activity";
  return null;
}

/** ponytail: graded from the scope's name; Google's per-scope list is the upgrade. */
export function workspaceScopeAccess(scope: string): Access {
  const s = scope.replace(/^https:\/\/www\.googleapis\.com\/auth\//, "");
  if (/(^|\.)readonly$|\.read$/.test(s) || ["openid", "email", "profile"].includes(s) || /userinfo\./.test(s)) return "read";
  if (/^(admin\.|cloud-platform$)/.test(s) || scope === "https://mail.google.com/") return "admin";
  return "write";
}

const latest = (ts: string[]) => ts.sort().pop() ?? null;
/** Epoch milliseconds as Google sends them (an int64 string), or nothing for 0/absent. */
const epoch = (v: unknown) => (v != null && Number(v) > 0 ? new Date(Number(v)).toISOString() : undefined);

function read(files: InputFile[]): Identity[] {
  const apps = new Map<string, { name: string; scopes: Set<string>; users: Set<string>; native: boolean }>();
  const asps: { a: Obj }[] = [];
  const used = new Map<string, string[]>();
  let activity = false;
  for (const f of files) {
    const doc = readJson(f);
    const kind = kindOf(doc);
    const list = items(doc) ?? [];
    if (list.some((o) => "verificationCode" in o || "password" in o)) throw new InventoryError(`${f.name}: a page holds a backup code or password; export tokens, asps and token activity only, and delete this file`);
    if (kind === "tokens") {
      for (const t of list) {
        const id = str(t.clientId);
        const app = apps.get(id) ?? { name: str(t.displayText) || id, scopes: new Set<string>(), users: new Set<string>(), native: t.nativeApp === true };
        for (const s of t.scopes as unknown[]) app.scopes.add(String(s));
        app.users.add(str(t.userKey));
        apps.set(id, app);
      }
    } else if (kind === "asps") {
      asps.push(...list.map((a) => ({ a })));
    } else if (kind === "activity") {
      activity = true;
      for (const e of list) {
        const at = isoTime((e.id as Obj).time, f.name);
        for (const ev of (e.events as unknown[]).filter(isObj)) {
          if (ev.name !== "activity" || !at) continue;
          const client = (Array.isArray(ev.parameters) ? ev.parameters : []).filter(isObj).find((p) => p.name === "client_id");
          if (client) used.set(str(client.value), [...(used.get(str(client.value)) ?? []), at]);
        }
      }
    }
  }

  const oauth = [...apps].map(([id, app]): Identity => ({
    id: `google-workspace:app/${id}`,
    kind: "oauth-app",
    platform: "google-workspace",
    displayName: app.name,
    status: "active",
    // Unknown (absent) without the activity log; null when the log holds no call by the app.
    ...(activity ? { lastUsedAt: latest(used.get(id) ?? []) } : {}),
    grants: [...app.scopes].sort().map((scope): Grant => ({ id: `scope/${scope}`, resource: "google-workspace:domain", permission: scope, access: workspaceScopeAccess(scope), usageKnown: false })),
    tags: ["third-party", `users:${app.users.size}`, ...(app.native ? ["native-app"] : [])],
    usageLevel: activity ? "per-identity" : "none",
  }));

  const passwords = asps.map(({ a }): Identity => {
    const owner = str(a.userKey);
    const created = epoch(a.creationTime);
    const last = epoch(a.lastTimeUsed) ?? null;
    return {
      id: `google-workspace:asp/${owner}/${str(a.codeId)}`,
      kind: "api-key",
      platform: "google-workspace",
      displayName: `${str(a.name) || "app password"} (${owner})`,
      owner: owner ? { name: owner, ...(owner.includes("@") && { email: owner }) } : null,
      status: "active",
      ...(created && { createdAt: created }),
      lastUsedAt: last,
      credentials: [{ id: `asp/${str(a.codeId)}`, type: "password", location: "platform", ...(created && { createdAt: created }), expiresAt: null, lastUsedAt: last }],
      grants: [],
      tags: ["app-password"],
      usageLevel: "per-identity",
    };
  });
  return [...oauth, ...passwords];
}

export const workspaceMapper: Mapper = {
  name: "google-workspace",
  accepts: (doc) => kindOf(doc) !== null,
  parse: (files) => read(files),
};
