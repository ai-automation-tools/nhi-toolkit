# nhi: the inventory hub

`@nhi-toolkit/hub`, CLI `nhi`. It syncs non-human identities from the systems that know them into
local snapshots and serves them to people, to the analyzers and to AI agents over MCP. Every
connector reads a folder of exported pages; fifteen also pull live, read-only, with credentials
passed by reference, and records of the same account in different sources are linked, never merged
([ADR-002](../../docs/decisions/adr-002-live-inventory-hub.md)). User docs: [install](https://nhi-toolkit.ai-automation-tools.dev/docs/hub-install.html)
and [one page per source](https://nhi-toolkit.ai-automation-tools.dev/docs/hub-live.html#sources).
Install: `npm install --global @nhi-toolkit/hub` (Node 22.18+).

```sh
nhi sync entra:contoso --from ./entra-export   # <connector>:<name>; aws, gcp, entra, okta, safeguard, cyberark, beyondtrust, delinea, sailpoint, vault, kubernetes, scim, github, google-workspace, slack, salesforce, one-identity-manager, csv
nhi list --orphans                             # no owner recorded, or none on record
nhi show "azure-entra:sp/…"                    # one identity as JSON
nhi export --out estate.json                   # one schema v0.2 inventory for the analyzers
nhi diff entra:contoso                         # what changed since the sync before
sdt analyze estate.json
nhi mcp                                        # MCP over stdio, read-only, for AI agents
```

To give an agent the inventory, add `nhi mcp` as a stdio MCP server, for example
`claude mcp add nhi -- nhi mcp --instance entra:contoso`. Its tools: `list_sources`,
`search_identities`, `get_identity`, `get_linked`, `list_grants`, `list_credentials`,
`find_orphans`, `list_findings`, `diff_snapshots` and `run_analyzer` (every analyzer), plus
the resource `schema://agent-inventory`. Nothing can sync, write or reach the network.
An MCP client sends what it reads to its model provider: the inventory holds no secrets, but
a list of unowned, privileged accounts is sensitive, so serve only the sources you'd paste there.

- **Snapshots** go to `$NHI_HOME/snapshots/<connector>/<name>/<syncedAt>.json` (default
  `~/.nhi`), append-only, the last 30 per instance. Folders are created `0700` and files `0600`;
  on Windows the user profile's ACL is the boundary.
- **The export folder** holds the same pages the [Scope Drift Trimmer export scripts](https://nhi-toolkit.ai-automation-tools.dev/docs/scope-drift-trimmer-exports.html)
  write, `exported-at.json` included. The data's time is the earliest a page records.
- **A `csv` source** is any system without an API: one row per account (or per account and
  right) plus a `csv-map.json` that names the columns, e.g.
  `{"csvMap": 1, "platform": "legacy-erp", "observationDays": 90, "columns": {"id": "Account", "displayName": "Name", "ownerEmail": "Owner Email", "permission": "Right", "access": "Level", "grantLastUsedAt": "Right Last Used"}}`.
  Fields: `id`, `displayName` (both required), `kind`, `status`, `ownerName`, `ownerEmail`,
  `ownerTeam`, `createdAt`, `lastUsedAt`, `resource`, `permission`, `access`, `grantLastUsedAt`.
  Unmapped columns are never read. Grant use is judged only with `grantLastUsedAt` and
  `observationDays`; a mapped owner left empty means none on record. Example:
  [`packages/core/tests/fixtures/csv/`](../core/tests/fixtures/csv/).
- **A `scim` source** is SCIM 2.0 `/Users` (and `/Groups`) list-response pages, saved one file
  per page, plus a `scim-map.json` that says which users are NHIs and who owns them, e.g.
  `{"scimMap": 1, "platform": "identityiq", "nhi": {"attribute": "userType", "kinds": {"RPA/Bots": "bot", "Service": "service-account"}}, "owner": "urn:ietf:params:scim:schemas:sailpoint:1.0:User:administrator"}`.
  An extension attribute is `<schema URN>:<attribute>`; check yours at `/scim/v2/Schemas`. Group
  membership becomes grants (SCIM keeps no use record). If the pages hold fewer users or groups
  than `totalResults`, the sync is stored as partial (`Partial: …`), and `nhi diff` won't report
  removals from it. Example: [`packages/core/tests/fixtures/scim/`](../core/tests/fixtures/scim/).
- **Live pulls** (connectors that have one) take the instance's settings from
  `$NHI_HOME/config.json`, e.g.
  `{"instances": {"entra:contoso": {"tenantId": "…", "clientId": "…", "clientSecret": "env:NHI_ENTRA_SECRET"}}}`,
  and run as `nhi sync entra:contoso` with no `--from`. A credential is always a reference:
  `env:NAME` or `cmd:<command>` (a vault CLI; it runs in your shell), resolved at call time and
  never written anywhere; a config holding a value is refused. Every call goes through one
  read-only client (`src/http.ts`): GET, plus the token POSTs a connector lists; https to the
  instance's hosts only; never a credential-retrieval path; a 30 s deadline; 429 and 503 retried
  (Retry-After or Okta's `x-rate-limit-reset`, jittered backoff, 5 tries); errors carry no header. `nhi mcp` never loads any of it.
- **Live connectors:** `entra` (Microsoft Graph). Config: `tenantId`, then `clientId` and
  `clientSecret` (a reference) for an app registration, or `accessToken` (a reference, e.g.
  `cmd:az account get-access-token --resource https://graph.microsoft.com --query accessToken -o tsv`).
  Least privilege: `Application.Read.All` (application permission); `AuditLog.Read.All` adds the
  sign-in report (needs Entra ID P1 or P2) and `AgentIdentity.Read.All` adds Entra Agent ID. Without
  either of the last two the sync goes on and prints a `Note:` naming what it skipped. Built from
  Microsoft's public docs and fictional pages; not yet run against a tenant.
- **`safeguard`** (One Identity Safeguard for Privileged Passwords, web API v4). Config: `appliance`,
  then `accessToken` (a reference to a command that prints a Safeguard user token, e.g. a
  certificate login through safeguard-ps's `Connect-Safeguard … -NoSessionVariable`), or
  `username` and `password` (the rSTS resource-owner grant, off by default on an appliance).
  The Auditor role is enough. Every read names its fields, so a RetrievableAccounts page can't
  carry an `ApiKey`; one that does stops the sync. A self-signed appliance certificate needs
  `NODE_EXTRA_CA_CERTS`. Built from One Identity's public `safeguard-ps` source; not yet run
  against an appliance.
- **`cyberark`** (CyberArk Privilege Cloud, Gen 2 API). Config: `identityTenant` (the id before
  `.id.cyberark.cloud`) and `subdomain` (before `.privilegecloud.cyberark.cloud`), then
  `clientId` and `clientSecret` (a service user set up as an OAuth confidential client; the
  secret by reference) or `accessToken` (a reference to a command that prints a platform token).
  Reads the Accounts list only, paged by `nextLink`. Least privilege: List accounts on each Safe
  to inventory, never Use or Retrieve accounts. Secret, check-out and rotation paths are refused,
  and a list page holding a secret value stops the sync. Built from CyberArk's public API docs
  and `ark-sdk-python`; not yet run against a tenant.
- **`beyondtrust`** (BeyondTrust Password Safe, public API v3). Config: `host`, then `clientId` and
  `clientSecret` (the secret by reference) or `accessToken`. The client is an Application user on an
  API Access Policy, with Password Safe System Management (Read) and Account Management (Read).
  Reads managed systems, then each system's managed accounts: one privileged account each, keyed
  `pam:<system>/<account>` plus its DN and UPN, with its rotation schedule and last change.
  Credential, request, session and change paths are refused; Description and
  ReleaseNotificationEmail never leave the pull. Built from BeyondTrust's public API reference;
  not yet run against an instance.
- **`kubernetes`** (one cluster). Config: `server` (`https://<host>[:port]`) and `token` by reference,
  such as `cmd:kubectl create token nhi-reader -n nhi --duration=10m`; a private CA goes in
  `NODE_EXTRA_CA_CERTS`. Reads service accounts, cluster and namespace role bindings (to accounts
  directly or through the `system:serviceaccounts` groups) and the roles they name, graded admin,
  write or read from their rules. Legacy token Secrets are listed as metadata only and become
  never-expiring credentials with their last-used day; an answer holding secret data stops the
  sync. A single Secret, configmaps and token minting are refused. The ClusterRole it needs is in
  `src/kubernetes-live.ts`. Built from the Kubernetes API reference; not yet run against a cluster.
- **`delinea`** (Delinea Secret Server, cloud or on-prem). Config: `url` (`https://<tenant>.secretservercloud.com`
  or `https://<host>/SecretServer`), then `username` and `password` by reference (an application
  account, OAuth password grant) or `accessToken`. Reads the secret search (`/api/v2/secrets`) and,
  for secrets with their own permissions, the Owner on each. Each secret is a privileged account with
  whether Secret Server rotates it, its template, folder, a failing heartbeat and out-of-sync state.
  The summary carries no username or machine, so a secret links to nothing. Secret Server has no
  permission that shows metadata without the password, so every path under one secret, exports,
  reports and one-time passwords are refused. Built from Delinea's published OpenAPI spec; not yet
  run against an instance.
- **`google-workspace`** (Admin SDK). Config: `accessToken` by reference (an admin's, or a service
  account's with domain-wide delegation) and `customer` (default `my_customer`). Reads user ids only,
  then each user's OAuth grants (`tokens`) and app-specific passwords (`asps`), and six months of
  Reports token activity, cut to time and client. Grants fold into one third-party `oauth-app` per
  client with the union of scopes and its last call; each app password is an `api-key` owned by its
  user, with its own last use. Needs `admin.directory.user.readonly`, `admin.directory.user.security`
  and, for last use, `admin.reports.audit.readonly`; the security scope also reaches backup codes,
  so `verificationCodes` is refused. Domain-wide delegation grants have no API and aren't read.
  Built from Google's Admin SDK reference; not yet run against a domain.
- **`sailpoint`** (SailPoint Identity Security Cloud, v2025 API). Config: `tenant` (the name
  before `.api.identitynow.com`), then `clientId` and `clientSecret` (a personal access token;
  the secret by reference) or `accessToken` (a reference to a command that prints a token). The
  token needs `idn:accounts:read`, and `idn:identity:read` for owner status (without it the sync
  goes on with a `Note:`); its user needs ORG_ADMIN, SOURCE_ADMIN, SOURCE_SUBADMIN or HELPDESK.
  Reads every account (the list can't be filtered on `isMachine`) and keeps only machine
  accounts and those ISC recommends as machine or agent (tagged `unclassified`), then their
  entitlements and owners. Password, token and OAuth-client paths are
  refused. Built from SailPoint's public OpenAPI specs; not yet run against a tenant.
- **`one-identity-manager`** (file mode). Pages from the Application Server's
  `GET /AppServer/api/entities/{table}?loadType=Slim&noUrls=true&displayColumns=...`: Person, ADSAccount,
  ADSGroup and ADSAccountInADSGroup, told apart by their key columns. Service and Machine identities
  and Service AD accounts become service accounts governed here: the identity's manager is the owner
  (marked as having left when inactive), AD groups in effect are grants, the last logon is the last
  use, and dn/sid/upn keys link the account to its directory or vault record. A page with a password
  column is refused. No live pull yet: the Application Server keeps its session in a cookie its
  docs don't name. Built from the REST API Reference Guide 9.2 and the AD guide 10.0.
- **`salesforce`** (one org). Config: `instance` (the My Domain, `https://<domain>.my.salesforce.com`),
  then `clientId` and `clientSecret` by reference (client credentials; the run-as user is API Only)
  or `accessToken`. Runs fixed SOQL queries only: users whose profile or a permission set is API Only,
  or whose license is Salesforce Integration; their permission sets; connected apps; and OAuth token
  use (app, user, last used; never a token value). Each user is a service account graded admin, read
  or other from its system permissions, with its last login and its manager as owner; each app has
  its token holders and last use. Needs View Setup and Configuration; token use needs Customize
  Application and is skipped with a note without it. Object permissions aren't read. Built from
  Salesforce's REST and Object Reference docs; not yet run against an org.
- **`slack`** (one workspace). Config: `token` by reference, an admin's user token with `users:read`
  and, for the install log, `admin`. Reads bot users from `users.list` (people are dropped unread)
  and the app install log from `team.integrationLogs`. Each app is one identity: its latest granted
  scopes graded from their names, who installed it (the owner), when, and whether it was since
  removed. Slack accepts GET for write methods too, so only those two methods may be called. A
  missing scope or a free plan skips the log with a note. No last use: Slack keeps none for app or
  bot tokens. An Enterprise org's app list and audit log aren't read. Built from Slack's Web API
  reference; not yet run against a workspace.
- **`vault`** (HashiCorp Vault). Config: `address` (`https://<host>[:port]`) and `token` by
  reference; optional `namespace` and `approleMounts` (else read from `sys/auth`). Reads identity
  entities whose every alias is a machine login (AppRole, Kubernetes, JWT, cert, a cloud), and every
  AppRole role with its secret IDs' accessor metadata (creation and expiry; the accessor is the
  fingerprint). Policies become grants; `root` is admin. Alias names, role IDs and secret IDs are
  never read; the accessor lookup is the only POST. A least-privilege policy is in
  `src/vault-live.ts`. Built from Vault's public API docs; not yet run against a Vault.
- **`gcp`** (Google Cloud). Config: `projects` (project ids) and `accessToken`, a reference to a
  command that prints a token, usually `cmd:gcloud auth print-access-token`; no key file is read.
  Per project it reads the service accounts, their user-managed keys, the project's IAM policy
  (people in it are dropped before a page is kept) and Policy Analyzer's last authentication for
  accounts and keys. Needs `iam.serviceAccounts.list`, `iam.serviceAccountKeys.list` and
  `resourcemanager.projects.getIamPolicy` (Security Reviewer has them), plus Activity Analysis
  Viewer for last use; without the last two the sync goes on with a `Note:`. Signing and
  token-minting calls are refused. With `scope` (`organizations/<n>` or `folders/<n>`) it also reads
  Cloud Asset `searchAllIamPolicies` for roles on the organisation, folders and single resources
  (`cloudasset.assets.searchAllIamPolicies`, in Security Reviewer). Built from Google's public docs;
  not yet run against a project.
- **`github`** (GitHub REST API, github.com). Config: `org` and `token`, a reference to a command
  that prints a token (`cmd:gh auth token`, or a script that mints a GitHub App installation
  token, which is the only kind that can list fine-grained tokens). Reads the org's app
  installations, fine-grained tokens with access to it, SSO-authorised credentials and every
  repository's deploy keys; each part the token can't read is skipped with a `Note:`.
  `token_last_eight`, public key text and billing details are dropped in the pull; Actions
  secrets and variables are refused. A deploy key on an archived repository is tagged
  `target-archived`. Built from GitHub's public OpenAPI description, and run against a real org
  on github.com on 2026-12-10.
- **`okta`** (Okta management API). Config: `domain` (e.g. `acme.okta.com`), then `accessToken`
  (a reference to a command that prints an OAuth access token from a service app granted
  `okta.clients.read`, `okta.appGrants.read`, `okta.logs.read`, `okta.apiTokens.read` and
  `okta.oauthIntegrations.read`) or
  `apiToken` (a reference to an SSWS API token, ideally a Read-Only Administrator's). It reads what
  the export recipe saves (service apps, their scope grants, 90 days of System Log for them, in
  queries of 40 apps) plus API-token metadata, which becomes `api-key` identities owned by the
  admin who made them, with no use record (Okta keeps none), and API service integrations, which
  become third-party apps with their granted scopes (folded into a listed service app with the same id). Without the log or token scopes the
  sync goes on with a `Note:`; without the log no grant is judged. With `"aiAgents": true` it also
  reads Okta for AI Agents (Beta, its own subscription, `okta.aiAgents.read`, which Okta lists for
  the Super Administrator role): each registered agent becomes an `ai-agent` identity (staged and
  inactive ones disabled) with its active signing keys as ids and dates only, and its sign-on app,
  when listed, is `used-by` it. Okta keeps no owner and no last use on an agent, so its owner is
  unknown and Orphan Owner reports it. `credentials/secrets`, `lifecycle/newSecret` and AI agent
  providers (whose configuration can hold the provider's credentials) are refused. Built from
  Okta's public API reference; not yet run against an org.
- **`aws`** (AWS IAM, through `@aws-sdk/client-iam`). Config: `profile` (a profile in `~/.aws`,
  SSO included), nothing (the SDK's default chain), or `accessKeyId` and `secretAccessKey` (and
  `sessionToken`) as references; `region` for another partition (default `us-east-1`). The
  SecurityAudit policy is enough. It reads `GetAccountAuthorizationDetails` (roles, their policies
  and the documents) and `GetRole` per role (`RoleLastUsed`, a 400-day window); each policy becomes
  a grant graded from its Allow statements, and service-linked roles are skipped. An SDK middleware
  refuses any other IAM command before a request is built, and never `GenerateCredentialReport`.
  IAM users without a console password (`GetLoginProfile` finds none) count as non-human: their own
  and their groups' policies become grants, each active access key a credential with its last use
  (`ListAccessKeys`, `GetAccessKeyLastUsed`). A user with a console password is a person and is left
  out; `"users": false` reads roles only. Built from AWS's public IAM API reference; not yet run
  against an account.
- **Linked, not merged:** the current view links records from different sources that share an
  exact key (`vaulted-by` a PAM record, `governed-by` an IGA record, else `same-as`) and gives each
  linked group one owner, by precedence: the IGA's, then the PAM's, then the directory's own.
  `"ownership": ["directory", "iga"]` in `$NHI_HOME/config.json` changes the order. Where sources
  name different people, the view keeps an owner conflict for the analyzers.
- **A sync writes nothing** when a page isn't the connector's, a value looks like a raw secret, or
  the result fails the schema.
- **The view** (`list`, `show`, `export`) is the newest snapshot of every instance, concatenated.
  Records from different sources are never merged.
- **`diff`** lists `+` added, `-` removed and `~` changed identities, grants and credentials
  (grants and credentials as `<identity>#<id>`). Use times (`lastUsedAt`) are only counted, and a
  partial sync never reports a removal. Name two snapshots to compare others. `--drift` shows only
  the access that grew (the `drift` analyzer) and exits 3 when there is some.
- **`mcp`** reads snapshots only. `--instance` (repeatable) limits it to the sources named.
  Lists come in pages of 50 (up to 200 with `limit`, and shorter when a page would pass about
  50 KB) with `truncated` and `nextOffset`. A string in a response that looks like a secret is
  replaced with `[redacted: looks like a secret]`. Every call is logged to
  `$NHI_HOME/mcp-audit.log`, and nothing but protocol reaches stdout.
- **Exit codes:** 0 ok, 1 nothing matched, 2 bad usage or an invalid input, 3 drift found
  (`diff --drift`).

**Schedule it** with [Cronsole](https://cronsole.ai-automation-tools.dev/): a
[daily live sync](https://cronsole.ai-automation-tools.dev/#/t/nhi-hub-sync) of one source and a
[weekly drift report](https://cronsole.ai-automation-tools.dev/#/t/nhi-hub-drift) over its newest two
snapshots. `scripts/build-registry.ts` writes them, with `registry/connectors.json` for the homepage's
sources grid, into `registry/`; edit the templates there, never the output.

Source: `src/main.ts` (commands), `src/sync.ts` (pages to snapshot), `src/diff.ts` (two snapshots compared), `src/mcp.ts` (the MCP server), `src/store.ts` (the
snapshot folder), `src/view.ts` (the current view), `src/connectors.ts` (connector ids and their
usage grade), `src/live.ts`, `src/http.ts` and `src/secrets.ts` (live pulls), `src/write.ts` (the
snapshot writer) and `src/serve.ts` (the `nhi mcp` entry, kept apart from all of those). Tests run with outbound connections blocked.
