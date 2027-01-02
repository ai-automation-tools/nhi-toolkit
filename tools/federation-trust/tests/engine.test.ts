import { strict as assert } from "node:assert";
import { test } from "node:test";
import { awsMapper, entraMapper, validateInventory, type Identity, type Inventory } from "@nhi-toolkit/core";
import { analyze, RULES } from "../src/engine.ts";

const GH = "token.actions.githubusercontent.com";
const doc = (identities: Identity[]): Inventory => ({ schemaVersion: "0.2", generatedAt: "2026-11-05T00:00:00Z", producer: { name: "t", version: "0" }, identities });
const id = (key: string, tags: string[], access?: "read" | "write" | "admin"): Identity => ({
  id: `t:${key}`, kind: "service-account", platform: "t", displayName: key, status: "active", tags,
  ...(access && { grants: [{ id: "g", resource: "r", permission: "p", access }] }),
});
const trust = (subject: string, issuer = GH) => [`oidc-trust:${issuer}|${subject}`];
const rules = (...identities: Identity[]) => analyze(doc(identities)).findings.map((f) => f.ruleId);

test("each rule, by subject", () => {
  assert.deepEqual(rules(id("a", ["trust:any-principal"])), [RULES.anyPrincipal]);
  assert.deepEqual(rules(id("a", trust(""))), [RULES.noSubject]);
  for (const s of ["*", "repo:*", "repo:example-org/*", "repo:example-org*", "repo:*/site:ref:refs/heads/main", "*:ref:refs/heads/main"]) {
    assert.deepEqual(rules(id("a", trust(s))), [RULES.wildcard], s);
  }
  for (const s of ["repo:example-org/site:*", "repo:example-org/site:ref:*", "repo:example-org/site:ref:refs/heads/*"]) {
    assert.deepEqual(rules(id("a", trust(s))), [RULES.anyRef], s);
  }
  assert.deepEqual(rules(id("a", trust("repo:example-org/site:pull_request"), "write")), [RULES.pullRequest]);
  for (const s of ["repo:example-org/site:pull_request", "repo:example-org/site:ref:refs/heads/main", "repo:example-org/site:ref:refs/heads/release/*", "repo:example-org/site:environment:production"]) {
    assert.deepEqual(rules(id("a", trust(s), "read")), [], s);
  }
  // another issuer: only a missing subject or a bare *
  assert.deepEqual(rules(id("a", trust("system:serviceaccount:ci:*", "oidc.example.com"))), []);
  assert.deepEqual(rules(id("a", trust("*", "oidc.example.com"))), [RULES.wildcard]);
  assert.equal(analyze(doc([id("a", trust("repo:example-org/site:*"), "admin")])).findings[0].severity, "critical");
  assert.equal(validateInventory(doc([])), null);
  assert.equal(validateInventory({ ...doc([]), findings: analyze(doc([id("a", trust(""))])).findings }), null);
});

test("a note counts what has no trust detail or an unreadable condition", () => {
  const app: Identity = { ...id("app", []), credentials: [{ id: "federatedIdentityCredential/1", type: "other" }] };
  const role: Identity = { ...id("r", []), id: "aws:arn:aws:iam::123456789012:role/old" };
  const r = analyze(doc([app, role, id("x", [`trust-unread:${GH}`])]));
  assert.equal(r.summary.withoutTrustDetail, 2);
  assert.match(r.notes[0], /^2 role\(s\) or app\(s\) have no trust detail/);
  assert.match(r.notes[1], /^1 identity\(ies\) have a subject condition/);
});

test("the AWS mapper records trusts as tags", () => {
  const web = (Condition?: object) => ({ Effect: "Allow", Action: "sts:AssumeRoleWithWebIdentity", Principal: { Federated: `arn:aws:iam::123456789012:oidc-provider/${GH}` }, ...(Condition && { Condition }) });
  const tags = (...Statement: object[]) => awsMapper.parse([{ name: "p.json", content: JSON.stringify({ Role: {
    Arn: "arn:aws:iam::123456789012:role/x", AssumeRolePolicyDocument: encodeURIComponent(JSON.stringify({ Statement })) } }) }])[0].tags;
  const any = (Condition?: object) => ({ Effect: "Allow", Action: "sts:AssumeRole", Principal: { AWS: "*" }, ...(Condition && { Condition }) });

  assert.deepEqual(tags(web()), ["trust-read", `oidc-trust:${GH}|`]);
  assert.deepEqual(tags(web({ StringLike: { [`${GH}:sub`]: ["repo:a/b:*", "repo:a/c:*"] } })), ["trust-read", `oidc-trust:${GH}|repo:a/b:*`, `oidc-trust:${GH}|repo:a/c:*`]);
  assert.deepEqual(tags(web({ StringEquals: { [`${GH}:sub`]: "repo:a/*" } })), ["trust-read", `oidc-trust:${GH}|repo:a/%2A`], "literal under StringEquals");
  assert.deepEqual(tags(web({ StringNotLike: { [`${GH}:sub`]: "repo:a/b:*" } })), ["trust-read", `trust-unread:${GH}`]);
  assert.deepEqual(tags(any()), ["trust-read", "trust:any-principal"]);
  assert.deepEqual(tags(any({ Bool: { "aws:SecureTransport": "true" } })), ["trust-read", "trust:any-principal"]);
  assert.deepEqual(tags(any({ StringEquals: { "aws:PrincipalOrgID": "o-example" } })), ["trust-read"]);
  assert.deepEqual(tags({ Effect: "Allow", Action: "sts:AssumeRole", Principal: { Service: "ec2.amazonaws.com" } }), ["trust-read"]);
});

test("the Entra mapper records each federated credential's issuer and subject", () => {
  const appId = "11111111-1111-1111-1111-111111111111";
  const objectId = "22222222-2222-2222-2222-222222222222";
  const file = (name: string, value: object[], context = "") => ({ name, content: JSON.stringify({ "@odata.context": context, value }) });
  const [sp] = entraMapper.parse([
    file("sp.json", [{ id: "sp1", appId, displayName: "deploy", servicePrincipalType: "Application" }]),
    file("apps.json", [{ id: objectId, appId, passwordCredentials: [] }]),
    file("fic.json", [{ id: "f1", issuer: `https://${GH}`, subject: "repo:example-org/site:pull_request", audiences: [] }],
      `https://graph.microsoft.com/v1.0/$metadata#applications('${objectId}')/federatedIdentityCredentials`),
  ]);
  assert.deepEqual(sp.tags, [`oidc-trust:${GH}|repo:example-org/site:pull_request`]);
});
