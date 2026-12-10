// Entra ID, live: the Graph pages the file-mode export writes, pulled read-only. Built from public
// Microsoft docs (links in core's sources/entra.ts) and fictional fixtures; doc-built until run
// against a tenant its user owns.
//
// Config: { "tenantId": "<guid or domain>", "clientId": "<app id>", "clientSecret": "env:…" }
//     or: { "tenantId": "…", "accessToken": "cmd:az account get-access-token --resource https://graph.microsoft.com --query accessToken -o tsv" }
// Least privilege (application permissions): Application.Read.All; AuditLog.Read.All for the
// sign-in report (Entra ID P1 or P2); AgentIdentity.Read.All for Agent ID. Without the last two,
// the sync goes on and says what it skipped.
import { InventoryError, type InputFile } from "@nhi-toolkit/core";
import { HttpError, type HttpPolicy, type ReadOnlyClient } from "./http.ts";
import type { InstanceConfig, LiveSource } from "./live.ts";

const GRAPH = "https://graph.microsoft.com";
const LOGIN = "https://login.microsoftonline.com";
/** First-party service principals; the mapper skips them, so their assignments aren't fetched. */
const MICROSOFT_TENANT = "f8cdef31-a31e-4b4a-93e4-5f571e91255a";
const MAX_PAGES = 1000;
export const SP_SELECT = "id,appId,displayName,appOwnerOrganizationId,servicePrincipalType,accountEnabled,appRoles,keyCredentials,passwordCredentials";
export const APP_SELECT = "id,appId,displayName,passwordCredentials,keyCredentials";
export const AGENT_SELECT = "id,appId,displayName,accountEnabled,appOwnerOrganizationId,agentIdentityBlueprintId";

const tenantOf = (config: InstanceConfig) => {
  const t = config.tenantId;
  if (typeof t !== "string" || !/^[A-Za-z0-9.-]+$/.test(t)) throw new InventoryError("entra config: tenantId (a GUID or domain) is required");
  return t;
};

export const tokenUrl = (tenant: string) => `${LOGIN}/${tenant}/oauth2/v2.0/token`;

/** Every page of a Graph collection, following @odata.nextLink, as files named `<name>-<n>.json`. */
async function collection(client: ReadOnlyClient, url: string, headers: Record<string, string>, name: string): Promise<InputFile[]> {
  const out: InputFile[] = [];
  for (let next: string | undefined = url; next; ) {
    if (out.length === MAX_PAGES) throw new InventoryError(`${name}: more than ${MAX_PAGES} pages`);
    const doc = (await client.get(next, headers)) as { "@odata.nextLink"?: unknown; value?: unknown[] };
    out.push({ name: `${name}-${out.length + 1}.json`, content: JSON.stringify(doc) });
    next = typeof doc["@odata.nextLink"] === "string" ? doc["@odata.nextLink"] : undefined;
  }
  return out;
}

const valuesOf = (files: InputFile[]) => files.flatMap((f) => ((JSON.parse(f.content) as { value?: Record<string, unknown>[] }).value ?? []));

/** A page the sync can do without: on 403 or 404 it is skipped, with a warning. */
async function optional(warn: (m: string) => void, what: string, need: string, pull: () => Promise<InputFile[]>): Promise<InputFile[]> {
  try {
    return await pull();
  } catch (e) {
    if (e instanceof HttpError && (e.status === 403 || e.status === 404)) {
      warn(`skipped ${what}: Graph answered ${e.status} (needs ${need})`);
      return [];
    }
    throw e;
  }
}

export const entraLive: LiveSource = {
  policy(config): HttpPolicy {
    const tenant = tenantOf(config);
    if (config.accessToken === undefined && (typeof config.clientId !== "string" || config.clientSecret === undefined)) {
      throw new InventoryError("entra config: clientId and clientSecret, or accessToken, are required");
    }
    return {
      hosts: ["graph.microsoft.com", "login.microsoftonline.com"],
      readPosts: [tokenUrl(tenant)],
      // Graph writes credentials only through these; the client refuses non-GET anyway.
      denyPaths: [/\/(addPassword|addKey|removePassword|removeKey)$/i],
    };
  },

  async pull(client, config, secret, warn) {
    const tenant = tenantOf(config);
    let token: string;
    if (config.accessToken !== undefined) {
      token = await secret(String(config.accessToken));
    } else {
      const body = new URLSearchParams({
        client_id: String(config.clientId), client_secret: await secret(String(config.clientSecret)),
        scope: `${GRAPH}/.default`, grant_type: "client_credentials",
      });
      const res = (await client.post(tokenUrl(tenant), body.toString(), { "content-type": "application/x-www-form-urlencoded" })) as { access_token?: unknown };
      if (typeof res.access_token !== "string") throw new InventoryError("entra: the token endpoint returned no access_token");
      token = res.access_token;
    }
    const h = { authorization: `Bearer ${token}`, accept: "application/json" };

    const sps = await collection(client, `${GRAPH}/v1.0/servicePrincipals?$select=${SP_SELECT}&$expand=owners`, h, "service-principals");
    const pages = [...sps];
    for (const sp of valuesOf(sps).filter((s) => s.appOwnerOrganizationId !== MICROSOFT_TENANT)) {
      pages.push(...await collection(client, `${GRAPH}/v1.0/servicePrincipals/${encodeURIComponent(String(sp.id))}/appRoleAssignments`, h, `app-role-assignments-${String(sp.id)}`));
    }
    pages.push(...await collection(client, `${GRAPH}/v1.0/oauth2PermissionGrants`, h, "oauth2-permission-grants"));
    const apps = await collection(client, `${GRAPH}/v1.0/applications?$select=${APP_SELECT}`, h, "applications");
    pages.push(...apps);
    for (const app of valuesOf(apps)) {
      pages.push(...await collection(client, `${GRAPH}/v1.0/applications/${encodeURIComponent(String(app.id))}/federatedIdentityCredentials`, h, `federated-credentials-${String(app.id)}`));
    }
    pages.push(...await optional(warn, "sign-in activity", "AuditLog.Read.All and Entra ID P1 or P2", () =>
      collection(client, `${GRAPH}/beta/reports/servicePrincipalSignInActivities`, h, "sign-in-activity")));
    const agents = await optional(warn, "Agent ID agent identities", "AgentIdentity.Read.All", () =>
      collection(client, `${GRAPH}/beta/servicePrincipals/microsoft.graph.agentIdentity?$select=${AGENT_SELECT}`, h, "agent-identities"));
    pages.push(...agents);
    const listed = new Set(valuesOf(sps).map((s) => String(s.id)));
    for (const a of valuesOf(agents).filter((a) => !listed.has(String(a.id)))) {
      pages.push(...await collection(client, `${GRAPH}/v1.0/servicePrincipals/${encodeURIComponent(String(a.id))}/appRoleAssignments`, h, `app-role-assignments-${String(a.id)}`));
    }
    return pages;
  },
};
