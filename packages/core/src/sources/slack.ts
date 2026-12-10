// Slack import: the workspace's bot users and its app install log, as the Web API returns them:
//   users-<n>.json             users.list            ({ ok, members: [...] }; bots only are read)
//   integration-logs-<n>.json  team.integrationLogs  ({ ok, logs: [...] })
// Shapes from docs.slack.dev/reference (methods/users.list, objects/user-object,
// methods/team.integrationLogs; read 2026-12-10).
//
// Each app becomes one identity, from its install log and its bot user: the scopes the log
// records as granted (the latest event that names scopes wins), who installed it (the owner),
// when, and whether it was since removed or disabled. Its bot user, matched by
// profile.api_app_id, gives its name and whether it's deleted. People in users.list are dropped
// unread. Slack keeps no last use for an app or bot token, and the log doesn't say who published
// an app, so no app is tagged third-party here.
import { readJson } from "../json.ts";
import type { Mapper } from "../mapper.ts";
import type { Access, Grant, Identity, InputFile } from "../types.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const list = (doc: unknown, key: string) => (isObj(doc) && Array.isArray(doc[key]) && doc[key].every(isObj) ? (doc[key] as Obj[]) : null);

type Kind = "users" | "logs";
function kindOf(doc: unknown): Kind | null {
  if (list(doc, "members")) return "users";
  if (list(doc, "logs")) return "logs";
  return null;
}

/** ponytail: graded from the scope's name; Slack's per-scope reference is the upgrade. */
export function slackScopeAccess(scope: string): Access {
  if (/^admin/.test(scope)) return "admin";
  if (/:(read|history)(\.|$)/.test(scope) || scope === "identify") return "read";
  if (/:write(\.|$)/.test(scope) || scope === "bot" || scope === "chat:write") return "write";
  return "other";
}

/** Slack dates are epoch seconds, as a number or a string. */
const epoch = (v: unknown) => (v != null && Number(v) > 0 ? new Date(Number(v) * 1000).toISOString() : undefined);

interface App { id: string; name: string; scopes: string[]; installer?: string; installedAt?: string; gone: boolean; bot?: Obj }

function read(files: InputFile[]): Identity[] {
  const apps = new Map<string, App>();
  const app = (id: string) => apps.get(id) ?? (apps.set(id, { id, name: "", scopes: [], gone: false }), apps.get(id)!);
  const events: Obj[] = [];
  for (const f of files) {
    const doc = readJson(f);
    if (kindOf(doc) === "logs") events.push(...list(doc, "logs")!);
    else for (const m of list(doc, "members") ?? []) {
      const p = isObj(m.profile) ? m.profile : {};
      if (m.is_bot === true && str(p.api_app_id)) app(str(p.api_app_id)).bot = m;
    }
  }
  // Oldest first, so the latest event decides scopes and whether the app is still there.
  for (const e of events.sort((a, b) => Number(a.date) - Number(b.date))) {
    const id = str(e.app_id) || (str(e.service_id) && `service-${str(e.service_id)}`);
    if (!id) continue;
    const a = app(id);
    if (str(e.service_type)) a.name = str(e.service_type); // the log names legacy services, not apps
    const change = str(e.change_type);
    if (change === "added" && !a.installedAt) { a.installedAt = epoch(e.date); a.installer = str(e.user_name) || str(e.user_id); }
    if (str(e.scope)) a.scopes = str(e.scope).split(",").map((s) => s.trim()).filter(Boolean);
    a.gone = change === "removed" || change === "disabled" ? true : change === "added" || change === "enabled" ? false : a.gone;
  }
  return [...apps.values()].map((a): Identity => {
    const bot = a.bot;
    const deleted = bot?.deleted === true;
    return {
      id: `slack:app/${a.id}`,
      kind: bot ? "bot" : "oauth-app",
      platform: "slack",
      displayName: str(bot?.real_name) || str(isObj(bot?.profile) ? bot.profile.real_name : "") || str(bot?.name) || a.name || a.id,
      owner: a.installer ? { name: a.installer } : null,
      status: a.gone || deleted ? "disabled" : "active",
      ...(a.installedAt && { createdAt: a.installedAt }),
      grants: [...new Set(a.scopes)].sort().map((scope): Grant => ({ id: `scope/${scope}`, resource: "slack:workspace", permission: scope, access: slackScopeAccess(scope), ...(a.installedAt && { grantedAt: a.installedAt }), usageKnown: false })),
      tags: [...(bot ? [`bot:${str(bot.id)}`] : []), ...(a.id.startsWith("service-") ? ["legacy-integration"] : [])],
      usageLevel: "none",
    };
  });
}

export const slackMapper: Mapper = {
  name: "slack",
  accepts: (doc) => kindOf(doc) !== null,
  parse: (files) => read(files),
};
