import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { entraMapper, type InputFile } from "@nhi-toolkit/core";
import { APP_SELECT, AGENT_SELECT, SP_SELECT, tokenUrl } from "../src/entra-live.ts";
import { pullSnapshot } from "../src/live.ts";
import { recordingFetch } from "./recording.ts";

// Contract test (ADR-002): the live Entra pull against a recording fake that answers with core's
// fictional Graph pages. Any other call fails it; every recorded call must be made exactly once;
// and the snapshot must match what file mode builds from the same pages.
const DIR = new URL("../../core/tests/fixtures/entra-graph/", import.meta.url);
const page = (name: string) => JSON.parse(readFileSync(new URL(name, DIR), "utf8"));
const G = "https://graph.microsoft.com";
const TENANT = "contoso.example";
const CONFIG = { tenantId: TENANT, clientId: "5e5e0000-0000-4000-8000-0000000000aa", clientSecret: "env:NHI_ENTRA_SECRET" };
const SECRET = "fake-client-secret-value";
const TOKEN = "fake-graph-access-token";
const NOW = new Date("2026-11-05T00:00:00Z");

const routes = (): Record<string, unknown> => ({
  [`POST ${tokenUrl(TENANT)}`]: { token_type: "Bearer", expires_in: 3599, access_token: TOKEN },
  [`GET ${G}/v1.0/servicePrincipals?$select=${SP_SELECT}&$expand=owners`]: page("service-principals-1.json"),
  [`GET ${G}/v1.0/servicePrincipals?$skiptoken=FAKEPAGE2`]: page("service-principals-2.json"),
  [`GET ${G}/v1.0/servicePrincipals/9a1b2c3d-0000-4000-8000-00000000b001/appRoleAssignments`]: page("app-role-assignments-9a1b2c3d-0000-4000-8000-00000000b001-1.json"),
  [`GET ${G}/v1.0/servicePrincipals/9a1b2c3d-0000-4000-8000-00000000b003/appRoleAssignments`]: page("app-role-assignments-9a1b2c3d-0000-4000-8000-00000000b003-1.json"),
  [`GET ${G}/v1.0/oauth2PermissionGrants`]: page("oauth2-permission-grants-1.json"),
  [`GET ${G}/v1.0/applications?$select=${APP_SELECT}`]: page("applications-1.json"),
  [`GET ${G}/v1.0/applications/a0a0a0a0-0000-4000-8000-0000000000f1/federatedIdentityCredentials`]: page("federated-credentials-a0a0a0a0-0000-4000-8000-0000000000f1-1.json"),
  [`GET ${G}/beta/reports/servicePrincipalSignInActivities`]: page("sign-in-activity-1.json"),
  [`GET ${G}/beta/servicePrincipals/microsoft.graph.agentIdentity?$select=${AGENT_SELECT}`]: page("agent-identities-1.json"),
  [`GET ${G}/v1.0/servicePrincipals/9a1b2c3d-0000-4000-8000-00000000b002/appRoleAssignments`]: page("app-role-assignments-9a1b2c3d-0000-4000-8000-00000000b002-1.json"),
});
const pull = (r: Record<string, unknown>) => {
  const rec = recordingFetch(r);
  return { rec, run: pullSnapshot("entra:contoso", CONFIG, NOW, { fetch: rec.fetch, env: { NHI_ENTRA_SECRET: SECRET } }) };
};

test("the live pull makes exactly the recorded calls, read-only, and builds what file mode builds", async () => {
  const r = routes();
  const { rec, run } = pull(r);
  const { doc, calls, warnings } = await run;
  assert.deepEqual(rec.unexpected, []);
  assert.deepEqual(rec.seen.map((s) => `${s.method} ${s.url}`).sort(), Object.keys(r).sort(), "each recorded call once, no other");
  assert.equal(calls, Object.keys(r).length);
  assert.deepEqual(warnings, []);
  assert.deepEqual(rec.seen.filter((s) => s.method !== "GET").map((s) => s.url), [tokenUrl(TENANT)]);

  const token = rec.seen[0];
  const form = new URLSearchParams(token.body);
  assert.deepEqual([form.get("grant_type"), form.get("scope"), form.get("client_secret")], ["client_credentials", `${G}/.default`, SECRET]);
  for (const s of rec.seen.slice(1)) assert.equal(s.headers.authorization, `Bearer ${TOKEN}`);

  const files: InputFile[] = readdirSync(DIR).filter((n) => n !== "exported-at.json").map((name) => ({ name, content: readFileSync(new URL(name, DIR), "utf8") }));
  assert.deepEqual(doc.identities.map((i) => i.id).sort(), entraMapper.parse(files, NOW).map((i) => i.id).sort());
  assert.deepEqual(doc.syncs!.map((s) => [s.mode, s.complete]), [["live", true]]);
  const text = JSON.stringify(doc);
  assert.ok(!text.includes(SECRET) && !text.includes(TOKEN), "neither the client secret nor the token is in the snapshot");
});

test("without the sign-in report or Agent ID permission the sync goes on and says what it skipped", async () => {
  const r = routes();
  r[`GET ${G}/beta/reports/servicePrincipalSignInActivities`] = new Response("{}", { status: 403 });
  r[`GET ${G}/beta/servicePrincipals/microsoft.graph.agentIdentity?$select=${AGENT_SELECT}`] = new Response("{}", { status: 403 });
  delete r[`GET ${G}/v1.0/servicePrincipals/9a1b2c3d-0000-4000-8000-00000000b002/appRoleAssignments`];
  const { rec, run } = pull(r);
  const { doc, warnings } = await run;
  assert.deepEqual(rec.unexpected, []);
  assert.deepEqual(warnings, [
    "skipped sign-in activity: Graph answered 403 (needs AuditLog.Read.All and Entra ID P1 or P2)",
    "skipped Agent ID agent identities: Graph answered 403 (needs AgentIdentity.Read.All)",
  ]);
  assert.equal(doc.identities.some((i) => i.kind === "ai-agent"), false);
});

test("a refused core call stops the sync, and the error carries no token", async () => {
  const r = routes();
  r[`GET ${G}/v1.0/applications?$select=${APP_SELECT}`] = new Response("{}", { status: 403 });
  const { run } = pull(r);
  await assert.rejects(run, (e: Error) => e.message === "GET graph.microsoft.com/v1.0/applications answered 403" && !e.message.includes(TOKEN));
});

test("config without a tenant or credential is refused before any call", async () => {
  for (const [config, message] of [
    [{ clientId: "x", clientSecret: "env:S" }, /tenantId/],
    [{ tenantId: "t" }, /clientId and clientSecret, or accessToken/],
    [{ tenantId: "bad/../tenant", accessToken: "env:T" }, /tenantId/],
  ] as const) {
    const rec = recordingFetch({});
    await assert.rejects(pullSnapshot("entra:x", config, NOW, { fetch: rec.fetch }), message);
    assert.deepEqual(rec.seen, []);
  }
});
