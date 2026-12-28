<h1 align="center">🗺️ Roadmap</h1>

<p align="center">
  <em>From two analyzers that read what you export to one inventory of every non-human identity, with the analyzers on top.</em>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/now-hub_phase_4:_breadth-F59E0B?style=for-the-badge" alt="Now: hub phase 4, breadth">
  <img src="https://img.shields.io/badge/stage-public_since_2026--11--03-2ea44f?style=for-the-badge" alt="Stage: public since 2026-11-03">
  <a href="README.md"><img src="https://img.shields.io/badge/↩-docs_home-6B7280?style=for-the-badge" alt="Back to docs"></a>
</p>

---

Worked by the suite roadmap routine (`nhi-toolkit-roadmap`, weekly), top to bottom, one item per
run. It may touch `packages/`, `site/`, the root workflows and `docs/`, and creates a brand-new
`tools/<name>/` for a *New tool* item, but never edits an existing analyzer's folder: each analyzer's own roadmap is `tools/<tool>/docs/ROADMAP.md`, worked
by that tool's routine. **Every item above `## After public release` is a go-live gate.** Ticking
an item adds its line to the [changelog](CHANGELOG.md) and updates any doc it made stale, in the
same commit.

Markers: `- [ ]` open, `- [-]` claimed by a run in progress, `- [x]` done, `- [!]` blocked
(the reason follows on the line). `small` marks an item a check verifies; `🔒 Needs owner`
marks one only the owner can do.

> [!NOTE]
> **Where we are, 2026-12-10.** [ADR-002](decisions/adr-002-live-inventory-hub.md) re-centres the
> suite on an inventory hub. `packages/core` holds the schema (v0.1 and v0.2, both published), validator
> and eighteen source mappers; `packages/hub` (`nhi`) syncs them into snapshots, pulls fifteen of
> them live (read-only, credentials by reference), links records across sources by exact keys,
> takes owners by precedence, diffs, and serves it all over a read-only MCP server. Ten analyzers
> run on top. Hub Phases 1 to 3 are done, demo at `/hub/`; Hub Phase 4 has every named connector
> and analyzer. GitHub is the first connector run against a real org (2026-12-10); the others are
> built from vendor docs and tested on fictional pages. Everything is on npm as `@nhi-toolkit/*`
> 0.1.0. Open: items blocked on vendor docs or a real system, and the owner's decisions.

## 🧱 Phase 1: One repo (done 2026-12-04)

Both tools in `tools/`, npm workspaces with one lockfile, one CI and one Pages site. See the
[changelog](CHANGELOG.md), 2026-12-04.

## 🏷️ Phase 2: Rename and hosts (done 2026-12-07)

Repo renamed `nhi-toolkit`, demos at `nhi-toolkit-demo.ai-automation-tools.dev`, one suite homepage
and Cronsole catalog at `nhi-toolkit.ai-automation-tools.dev`, `scope-drift-trimmer` archived and
forwarded. See the [changelog](CHANGELOG.md), 2026-12-04 and 2026-12-09.

## 🔗 Phase 3: Everything that named the old repos (done 2026-12-04)

Routines, landing page, apex, org docs, favicons and agent-skills follow the move. See the
[changelog](CHANGELOG.md), 2026-12-04.

## 🚦 Public release

- [x] Public: the repo kept GhostGrant's public status (2026-11-03); Scope Drift Trimmer's code was public since 2026-11-24 — done 2026-12-04

## After public release

Nothing below blocks go-live.

### 🧭 Hub Phase 0: Decide and reposition

- [x] ADR-002: one inventory hub with read-only live connectors, credentials by reference (`env:`, `cmd:`), file mode the default and the demo path, analyzers offline, self-hosted only, repo name kept and CLI `nhi` — done 2026-12-10: `docs/decisions/adr-002-live-inventory-hub.md`; Scope Drift Trimmer's ADR-001 marked amended
- [x] `small` This roadmap rewritten as the hub's roadmap — done 2026-12-10
- [x] `small` README tagline, package description and `AGENTS.md` lead with the inventory; the tools are called analyzers — done 2026-12-10
- [x] Suite roadmap routine `nhi-toolkit-roadmap` in claude-routines works this file (fenced to `packages/`, `site/`, root workflows and `docs/`), branch prefix `roadmap/auto-nhi-` added to `org-pr-sweep`'s `branchPrefixes` in the same change, on a free evening slot (check `schtasks /query` first) — done 2026-12-10: claude-routines 1c0fd20, Fridays 20:30 through Org Roadmaps; the sweep's default `roadmap/auto-` prefix covers its branches. It also queues and builds the tools the org pipeline hands this suite
- [x] Both tool routines' `description` fields name this repo and what each tool does today, and each prompt says "read types and the schema from `packages/core`; never vendor a copy"; both upstream jobs watch `packages/core`. *Done 2026-12-10 (claude-routines): the four GhostGrant and Scope Drift Trimmer jobs name `tools/<tool>` in this repo; the old vendored-schema rules point at `packages/core/schema/`; the Scope Drift Trimmer upstream check also works the new root [`docs/UPSTREAMS.md`](UPSTREAMS.md) (every live connector and library), so a shared connector's drift is caught once.*
- [x] Ripples of the new purpose: the org landing page's suite card and `docs/`, the `org-docs/README.md` row, and the Agent Security Suite README's *Suite members* row (role: "the inventory the other members read"). *Done 2026-12-10: landing page #123 (card, README, org map, links), org-docs #21 (both rows, the suite flow diagram).*

### 🧩 Hub Phase 1: One core (done 2026-12-10)

- [x] `packages/core` (`@nhi-toolkit/core`, browser-safe) holds the one schema, its one validator and the shared types; the email rule is the stricter one (a dot in the domain) — done 2026-12-10: `packages/core/{schema,src}`, keyword-coverage and message tests in `packages/core/tests/`
- [x] Scope Drift Trimmer reads types, schema, validator, `readJson`, `isoTime` and `clean` from core; its demo loads core through an import map — done 2026-12-10: `schemas/` deleted, existing tests pass, demo verified in a browser
- [x] GhostGrant reads the schema, validator, `looksLikeSecret` and `strings` from core; its own validator and schema copy are gone; its error messages read as before — done 2026-12-10: existing tests pass unchanged
- [x] The AWS, Entra and Okta import mappers move to `packages/core/src/sources/<source>.ts` behind a `Mapper` interface (today's `Adapter`, renamed: `name`, `accepts`, `parse`, `dataTimes`). The `SdtExtensions` they produce (AWS recommendations, Okta read-only grant ids) stay Scope Drift Trimmer's: split them out as an SDT-side step, or carry them as schema v0.2 fields, so core holds no tool-specific types. Scope Drift Trimmer's import tests pass unchanged — done 2026-12-10: `packages/core/src/{mapper.ts,sources/}`; the mappers' extra output is core's source-neutral `SourceNotes` (`extensions` renamed `notes`), and `SdtExtensions` extends it with `dataTime` only; contract and import tests pass unchanged

### 🗄️ Hub Phase 2: The hub, offline (done 2026-12-10)

Done when an agent can answer "which NHIs have no owner?" over MCP from fictional files.

- [x] Schema v0.2 draft beside v0.1 in `packages/core/schema/`, all additions optional: `platform` a pattern `^[a-z0-9-]+$` (old enum values stay valid); `kind` adds `privileged-account`, `api-key`, `workload-identity`; identity `source { instance, connector, nativeId, syncedAt }`, `correlationKeys[]`, `links[{ rel, target }]`, `provenance[{ field, source }]`, `usageLevel`; credential `managedBy`, `vaultRef` (a non-secret path), `rotationPolicy`; document `syncs[{ instance, connector, startedAt, dataTime, complete, counts, error }]`; finding `owaspNhi[]` (`NHI1`–`NHI10`). Arrays, not maps; no `oneOf`. Every reader accepts `schemaVersion` `"0.1"` or `"0.2"` (Scope Drift Trimmer refuses anything but `"0.1"` today), with a test per tool — done 2026-12-10: `packages/core/schema/agent-inventory-v0.2.schema.json` (also adds `syncs[].mode`), `validateInventory` picks the schema by `schemaVersion`; Scope Drift Trimmer keeps the input's version, GhostGrant exports v0.2 when an import was v0.2
- [x] `packages/hub` workspace, bin `nhi`: `nhi sync <instance> --from <dir>` reads export pages through core's mappers and writes `~/.nhi/snapshots/<instance>/<syncedAt>.json` (owner-only permissions, append-only, keep the last N) with a `syncs[]` entry; Scope Drift Trimmer's `import.ts` logic becomes this file mode. Tests over fictional fixtures, with outbound sockets blocked — done 2026-12-10: `packages/hub/src/{sync,store}.ts`, `tests/hub.test.ts` under `block-network.mjs`; snapshots at `<connector>/<name>/` and the last 30 kept. Scope Drift Trimmer keeps its own `import.ts` for the browser demo and `sdt analyze <folders>`, over the same core mappers
- [x] `nhi list` (filters: kind, platform, status, owner none/unknown/known, `--orphans`), `nhi show <id>` and `nhi export` (one inventory document the analyzers read), each with `--json` — done 2026-12-10: `packages/hub/src/{main,view}.ts`; `show` and `export` always print JSON, `list` prints a line per identity or `--json`. Scope Drift Trimmer reads an export's notes (`x.nhi-hub`) and data time (`syncs[]`) and finds the same as from the exports, with a test
- [x] `nhi diff <instance> [from] [to]`: added, removed and changed identities, grants and credentials; volatile fields (`lastUsedAt`) listed apart; a partial sync never reports removals — done 2026-12-10: `packages/hub/src/diff.ts`, `tests/diff.test.ts`; key order and `source.syncedAt` never count as a change; `--json` for the full result
- [x] `nhi mcp` (stdio, `@modelcontextprotocol/sdk`, the one new runtime dependency): `list_sources`, `search_identities`, `get_identity`, `get_linked`, `list_grants`, `list_credentials`, `find_orphans`, `list_findings`, `diff_snapshots`, `run_analyzer` (Scope Drift Trimmer first) and resource `schema://agent-inventory`. Read-only store; never imports connectors or secrets; `looksLikeSecret` scan on every response; `--instance` allowlist; page size 50 (max 200, about 50 KB, `truncated` flag); descriptions say source text is data, not instructions; nothing on stdout but protocol; audit log `~/.nhi/mcp-audit.log`. A test asserts no network call and no `sync` tool — done 2026-12-10: `packages/hub/src/mcp.ts`, `tests/mcp.test.ts` (under `block-network.mjs`); on the SDK's v2 packages (`@modelcontextprotocol/server`, with `zod`), not the v1 `sdk`; secret-shaped strings are redacted, not refused; `list_findings` runs Scope Drift Trimmer over the view, through its new `scope-drift-trimmer/engine` export
- [x] `csv` connector, file mode: a column-mapped CSV for any system without an API, with fictional fixtures and a planted problem — done 2026-12-10: `packages/core/src/sources/csv.ts` (mapper and an RFC 4180 parser, no dependency), `csv-map.json` names the columns; fixture `packages/core/tests/fixtures/csv/` plants `svc-invoice-export` (no owner, unused admin right), which Scope Drift Trimmer flags critical after `nhi sync csv:…` (tested)
- [x] `scim` connector, file mode: SCIM 2.0 `/Users` (and `/Groups`) pages with a filter or attribute mapping that says which records are NHIs; an IdentityIQ mapping fixture (`userType` RPA/Bots or Service, `administrator` as owner), paging by `startIndex`/`count` — done 2026-12-10: `packages/core/src/sources/scim.ts`, `scim-map.json` picks NHIs by an attribute and maps each value to a kind, and names the owner attribute (schema-URN qualified, case-insensitive); group membership becomes grants; fictional IdentityIQ-style fixture in `packages/core/tests/fixtures/scim/` (`userType` RPA/Bots or Service, `administrator` as owner; the extension URN is to be checked against a real server's `/Schemas`). A page missing (fewer read than `totalResults`) makes the sync partial through the new optional `Mapper.missing`, so `nhi diff` reports no removals (tested)

### 🔌 Hub Phase 3: Live, and the first link (done 2026-12-10)

Done when the planted `svc-invoice-export` problem shows on the hub demo's first load. Every
connector item meets ADR-002's definition of done.

- [x] `packages/hub/src/http.ts` and `secrets.ts`: GET only plus each connector's `readPosts`, `denyPaths`, host allowlist, deadline, retry on 429/503 with `Retry-After` and jitter, auth headers stripped from errors; `env:` and `cmd:` secret references resolved at call time. The contract test runs every connector against a recording fake and fails on any other call or field — done 2026-12-10: `packages/hub/src/{http,secrets,live}.ts`, the fake in `tests/recording.ts` (every live connector's test uses it), config in `$NHI_HOME/config.json` with literal credentials refused; `nhi mcp` now starts from `src/serve.ts` and the snapshot writer is `src/write.ts`, so the MCP process loads neither (a test walks its import graph)
- [x] Entra ID connector, live and file: `servicePrincipals`, `applications` (credential metadata, never `secretText`), federated credentials, Agent ID (`microsoft.graph.agentIdentity`); sign-in activity graded `per-identity` — done 2026-12-10: core's `sources/entra.ts` reads applications (their secrets and certificates join the service principal's credentials, ids and dates only; `hint` is never copied), federated credentials (no secret, so metadata only) and agent identities (kind `ai-agent`); live pull in `packages/hub/src/entra-live.ts` (client credentials or an `accessToken` reference; `Application.Read.All`, plus `AuditLog.Read.All` and `AgentIdentity.Read.All`, each skipped with a note when refused). Contract test `tests/entra-live.test.ts` over fictional Graph pages. Doc-built from Microsoft Learn (links in the mapper); not yet run against a tenant
- [x] One Identity Safeguard connector, file then live: `AssetAccounts`, `Assets`, API key metadata, `A2ARegistrations` and `RetrievableAccounts` **always with a `fields=` allowlist** (it returns the live `ApiKey` otherwise); Auditor role; usage `proxy`. Public vendor docs and fictional fixtures only — done 2026-12-10: core's `sources/safeguard.ts` (vaulted accounts with `pam:`, `dn:`, `sid:` keys; A2A registrations as workloads whose grants are the accounts they retrieve, each account `used-by` them; a page holding an `ApiKey` is refused) and `packages/hub/src/safeguard-live.ts` (`fields=` on every GET, `page`/`limit` paging, a token reference or the rSTS login; the A2A service, `ApiKey`, password, key and check-out paths denied). Built from One Identity's public `safeguard-ps` source. Graded usage `none`, not `proxy`: nothing read records a check-out (that needs the access-request history, a later item). `Assets` isn't fetched; the account pages carry the asset's id and name. Not yet run against an appliance
- [x] Correlation keys and links in core's mappers (`sid:`, `dn:`, `upn:`, `pam:`, `appid:`, `email:`; `same-as`, `vaulted-by`, `governed-by`, `used-by`), exact keys only — done 2026-12-10: `packages/core/src/correlate.ts` (`correlationKey` normalises, `linkIdentities` links records from different sources that share a key: `vaulted-by` a PAM record, `governed-by` an IGA record, else `same-as`); Entra gives `appid:`, Safeguard `pam:`/`dn:`/`sid:` and `used-by`, SCIM `email:` plus any attribute its map names under `keys`. The hub's current view links, never merges. Scope Drift Trimmer's own import drops the v0.2 fields and stays v0.1
- [x] Ownership precedence (IGA, PAM, directory or sponsor, tags), configurable, recorded in provenance; disagreements become `owner-conflict` findings — done 2026-12-10: `packages/core/src/ownership.ts` (`resolveOwners`: each linked group takes the owner of its highest-precedence source, recorded in `provenance`; groups naming different people are returned as conflicts). The hub view applies it, `ownership` in `$NHI_HOME/config.json` sets the order (`iga`, `pam`, `directory`; tags and sponsors count as the directory's own owner), and conflicts ride in `x.nhi-hub.ownerConflicts` for `tools/orphan-owner` to report
- [x] `tools/unvaulted-privileged`: a privileged NHI in a directory with no `vaulted-by` link to any PAM (OWASP NHI7) — done 2026-12-10: engine, CLI `nhi-unvaulted`, tests over core's Entra and Safeguard fixtures; reports nothing (with a note) when the inventory has no PAM source; `nhi mcp` runs it
- [x] `tools/orphan-owner`: no owner, an unreachable owner (their human account disabled in IGA), an owner conflict (OWASP NHI1) — done 2026-12-10: engine, CLI `nhi-orphans`, tests; an unreachable owner is v0.2's new optional `owner.active: false`, which the SCIM mapper sets from the owner's own record (with their email); linked records are reported once; `nhi mcp` runs it. Neither new analyzer has a site demo yet: the hub demo below shows both
- [x] Hub demo at `nhi-toolkit-demo.ai-automation-tools.dev/hub/`: a fictional estate in three sources with one problem only correlation finds, shown on first load: `svc-invoice-export` is privileged in Entra, vaulted nowhere and owned by a leaver in IGA — done 2026-12-10: `packages/hub/demo/` (`npm run build:demo`) syncs core's Entra and Safeguard fixtures and a fictional IGA (SCIM) through the hub's own sync, link, owner and analyzer code into a static page; `tests/demo.test.ts` pins the planted problem; the Pages workflow publishes it at `/hub/`

### 🌐 Hub Phase 4: Breadth (one a week)

File mode first for every connector; each meets ADR-002's definition of done.

- [x] Okta connector, live (mapper exists): service apps, grants, API tokens (no last-used field); `credentials/secrets` on the deny list. *Done 2026-12-10: API tokens become `api-key` identities with use grade `none`; Okta's `x-rate-limit-reset` is honoured; private_key_jwt and DPoP are left to a `cmd:` that prints a token.*
- [x] Okta API service integrations (`/integrations/api/v1/api-services`, `okta.oauthIntegrations.read`) *Done 2026-12-10: the reference still doesn't say whether an instance is also an OAuth client, so one whose `id` or client link matches a listed service app is tagged there, and the rest become third-party apps with their granted scopes.*
- [x] AWS connector, live through `@aws-sdk/client-iam` (no hand-rolled SigV4), SecurityAudit policy; `GetAccountAuthorizationDetails`, `RoleLastUsed` via `GetRole`; never `GenerateCredentialReport` (it overwrites the account's stored report). *Done 2026-12-10: roles only, as the mapper has always read AWS; each attached or inline policy is a grant graded from its Allow statements; service-linked roles skipped; an SDK middleware refuses every IAM command but the two reads. `GetAccessKeyLastUsed` moved to the next item, since access keys belong to IAM users.*
- [x] AWS IAM users that are NHIs, and their access keys (`ListAccessKeys`, `GetAccessKeyLastUsed`) *Done 2026-12-10: the rule is no console password (`GetLoginProfile`); a CLI-only person reads as non-human, which the docs say. A tag convention can come later if the owner wants one.*
- [x] CyberArk Privilege Cloud connector: `Accounts` per Safe and discovered accounts (the free "unvaulted" signal); handle both `lastModifiedTime` and `lastModifiedDateTime`; usage `proxy`. *Done 2026-12-10, vaulted accounts only: each Accounts list entry is a privileged account with a `pam:<address>/<userName>` key, its Safe as a tag, and whether the CPM manages its secret; one list across all Safes the service user can see (List accounts is enough). Usage is `none`: the list records no check-out. `secretManagement.lastModifiedTime` is when the management settings changed, not a rotation, so it isn't read. Discovered accounts moved to the next item.*
- [ ] CyberArk discovered accounts (the "unvaulted" signal): CyberArk has moved discovery to its new Discovery service and its reference to the Identity Protection docs, which couldn't be read on 2026-12-10; the Gen 2 `DiscoveredAccounts` shape is known only from community code. Build once the vendor's reference can be read, reading `lastModifiedDateTime` there
- [x] SailPoint ISC connector: `/accounts/v1` with `isMachine`; machine-identity endpoints only when present. *Done 2026-12-10, on the v2025 API (`/v2025/accounts`; there is no `/accounts/v1`): accounts with `isMachine: true` become service accounts owned by their `ownerIdentity`, a TERMINATED, DEACTIVATED or DISABLED owner is a leaver (`idn:identity:read`, skipped with a note without it), each entitlement is a grant (`admin` when ISC marks it privileged), and a DN, SID or UPN the source aggregates is a key, so the directory record is `governed-by` the ISC account. The list can't be filtered on `isMachine`, so the pull reads every account and drops the people before a page is kept. Usage `none`: account usage insights need `idn:identity-history:manage`, a manage scope.*
- [ ] SailPoint ISC connector: move from `/v2025` to the per-service versions. SailPoint now versions each service on its own (`/accounts/v1`, `/accounts/v2`, and `identities` and `entitlements` under `idn/apis`), documents services once instead of per yearly release, and gives a deprecated version two years (https://developer.sailpoint.com/docs/api/api-versioning-strategy, https://github.com/sailpoint-oss/api-specs/tree/main/idn/apis, read 2026-12-23; no v2025 end date found). Where: `packages/hub/src/sailpoint-live.ts`, `packages/core/src/sources/sailpoint.ts`, their tests and fixtures. Done when: every path the connector calls is a published per-service version, the response fields are checked against that spec, tests pass and the `docs/UPSTREAMS.md` row says so.
- [ ] `small` GitHub connector: send `X-GitHub-Api-Version: 2026-03-10` before `2022-11-28` ends on 2028-03-10 (https://docs.github.com/rest/about-the-rest-api/api-versions, read 2026-12-23). Check each endpoint it calls against https://docs.github.com/rest/about-the-rest-api/breaking-changes. Where: `packages/hub/src/github-live.ts` and its test, the header comment in `packages/core/src/sources/github.ts`. Done when: tests assert the new version and the `docs/UPSTREAMS.md` row says so.
- [ ] SailPoint ISC machine identities and machine accounts (`/v2025/machine-identities`, `/v2025/machine-accounts`): both are experimental (`X-SailPoint-Experimental`); add once they leave experimental, or behind a config switch if an owner asks
- [x] SailPoint ISC accounts ISC recommends as machine (`recommendation.type eq "MACHINE"`, which the list can filter): flag them as unclassified NHIs *Done 2026-12-10: `MACHINE` and `AGENT` recommendations are kept, tagged `unclassified` and `recommended:<type>/<method>`.*
- [x] GCP connector: service accounts and keys, Policy Analyzer last-authentication (day granularity). *Done 2026-12-10, per project the instance names: service accounts, their user-managed keys (disabled ones dropped), the roles the project's IAM policy binds to them (people in the policy never reach a page), and Policy Analyzer's last authentication for accounts and keys. An account Policy Analyzer observed but never saw authenticate has every role judged unused over the observation period; use isn't known per role. The token comes from a `cmd:` (usually `gcloud auth print-access-token`); no key file is read. Roles are graded by name.*
- [x] GCP grants above the project (folder and organisation policies) and on single resources (Cloud Asset Inventory `searchAllIamPolicies`) *Done 2026-12-10: opt-in with `scope`; project-level search results are skipped (each listed project's policy is read already), and IAM conditions are ignored.*
- [x] GitHub connector: org installations, fine-grained PATs (GitHub App token only), deploy keys, SSO credential authorizations. *Done 2026-12-10, for one org on github.com: app installations (a grant per permission), fine-grained tokens with access to the org (owner, last use, a grant per permission), SSO-authorised credentials (owner, last access, a grant per scope; `token_last_eight` never leaves the pull) and every repository's deploy keys (read or write, last use; the public key isn't kept). Each part goes on with a note when the token can't read it. The token comes from a `cmd:`; minting a GitHub App installation token is left to that command. A deploy key never used isn't judged unused: GitHub gives no observation window.*
- [x] GitHub: which repositories a fine-grained token with selected repositories reaches (`/orgs/{org}/personal-access-tokens/{id}/repositories`), and GitHub Enterprise Server (`apiUrl`) *Done 2026-12-10; untested against a real GHES.*
- [x] Tier 3: HashiCorp Vault (identity entities from machine logins, AppRole roles and their secret IDs; file and live). *Done 2026-12-10; doc-built, not yet run against a Vault. Token accessors (need `sudo`) aren't read.*
- [x] Tier 3: BeyondTrust Password Safe (managed systems and accounts, rotation; file and live). *Done 2026-12-10; doc-built, not yet run against an instance.*
- [x] Tier 3: Kubernetes (service accounts, RBAC bindings graded from their roles, legacy token Secrets as metadata; file and live). *Done 2026-12-10; doc-built, not yet run against a cluster.*
- [x] Tier 3: Google Workspace (third-party OAuth apps folded from users' grants, with their scopes and last call from Reports token activity; app-specific passwords; file and live). *Done 2026-12-10; doc-built, not yet run against a domain. Domain-wide delegation grants have no API and aren't read.*
- [x] Tier 3: Delinea Secret Server (secret summaries as privileged accounts, rotation, owners; file and live). *Done 2026-12-10; doc-built, not yet run against an instance. Summaries carry no username or machine, so a secret links to no directory record; per-secret audits (last use) aren't read.*
- [x] Tier 3: Slack (apps from the install log and bot users, latest scopes, installer, removed; file and live). *Done 2026-12-10; doc-built, not yet run against a workspace. Enterprise org apps and the audit log (`admin.apps.*`, `auditlogs:read`) aren't read; no last use exists.*
- [x] Tier 3: Salesforce (API Only and integration users graded from profile and permission sets, last login, manager; connected apps with token use; file and live). *Done 2026-12-10; doc-built, not yet run against an org. Object permissions aren't read; the integration license is matched by its label.*
- [x] Tier 3: One Identity Manager, file mode (Service and Machine identities and Service AD accounts, manager as owner, AD groups in effect, last logon, dn/sid/upn keys). *Done 2026-12-10; built from the archived 9.2 REST guide and 10.0 AD guide, not yet run against a server.*
- [x] First live sync against a real tenant: GitHub, on a real org (2026-12-10). Installations, deploy keys and SSO credentials matched the API; it surfaced two write deploy keys left on archived repositories, now tagged `target-archived` and reported by Credential Age. *Done 2026-12-10.*
- [ ] One Identity Manager live pull: the Application Server keeps its session in a cookie the guide doesn't name; needs a server to confirm it, and the hub client to carry a cookie.
- [ ] Tier 3 connectors, one item each when reached: Saviynt (once its docs can be read)
- [x] `tools/credential-age` (NHI7): secrets past an age limit (90 days, `--max-age`), long-lived keys with no expiry, secrets never used. *Done 2026-12-10: engine, CLI `nhi-credential-age`, tests over core's GitHub pages; age counts from rotatedAt, else createdAt; an undated secret isn't judged and a note counts them; a vault-rotated secret is left to the vault; `nhi mcp` runs it.*
- [x] `tools/prefer-federated` (NHI4): static secrets on clouds that offer workload identity federation. *Done 2026-12-10: engine, CLI `nhi-prefer-federated`, tests over core's Entra and Google Cloud pages; an Entra client secret beside a federated credential is high, any other Entra client secret, AWS access key or Google Cloud user-managed key medium; certificates aren't counted; `nhi mcp` runs it.*
- [x] `tools/third-party-app` (NHI3): vendor apps with admin or write access, or with access and no use. *Done 2026-12-10: engine, CLI `nhi-third-party`, tests; reads the `third-party` tag, which the Entra mapper now sets on a service principal another tenant publishes (home tenant from the exported app registrations; publisher id and verified publisher kept) and the GitHub mapper on every app installation; `nhi mcp` runs it.*
- [x] `tools/drift` (NHI5): access that grew between two snapshots of one source. *Done 2026-12-10: engine, CLI `nhi-drift <before> <after>`, tests; grants added or raised to admin (high) or write (medium), a new identity already holding admin, a secret issued to an existing identity; only growth is reported, so a partial sync can't raise a false finding; `nhi mcp` runs it over each source's newest two snapshots.*
- [x] Analyzers, one folder each under `tools/`, every rule mapped to the OWASP NHI Top 10: `human-use` (NHI10) and `reuse` (NHI9). *Done 2026-12-10: `human-use` flags identities a connector tags `interactive-use:<date>` (the Entra mapper does when an app holding only application permissions shows a delegated client sign-in in the window); `reuse` flags a vaulted account two or more workloads can retrieve (Safeguard A2A `used-by` links) and a credential fingerprint on two or more identities. Other sources' sign-in detail (Okta System Log grant types, PAM check-outs by people) would feed `human-use` when a connector records it.*
- [x] Suite homepage sources grid: a workflow writes `registry/connectors.json` from `packages/hub/src/connectors/*` (name, tier, modes, usage grade, doc-built or tenant-verified) to `nhi-toolkit-site`, and the page draws it. *Done 2026-12-10: `packages/hub/src/catalog.ts` labels each connector (name, category, tenant-verified); `packages/hub/scripts/build-registry.ts` writes `packages/hub/registry/connectors.json` and a test fails when it's stale or a connector has no label; `publish-registry.yml` copies it beside the Cronsole catalog. The homepage's `#hub` section draws one card per source and lists the six hub analyzers. Category stands in for tier.*
- [x] Suite docs gain a Hub group: `hub-install`, `hub-sources` (config and secret references), `hub-mcp` (client config for Claude Code, Codex and Antigravity, plus the data-egress warning) and one `source-<id>` page per connector, paired with each connector PR. *Done 2026-12-10: `hub-install`, `hub-sync`, `hub-live` (settings, secret references, guarantees, links, owners), `hub-mcp` (Claude Code, Codex and Antigravity, the data-egress warning) and ten `source-<id>` pages (what it reads, permissions, good to know, export). The homepage's source cards link to them. `hub-live` keeps the `hub-sources` role under its old name, so no link broke.*
- [x] Cronsole templates: `nhi sync` daily, and `nhi diff` with the `drift` analyzer weekly, published through the existing registry flow. *Done 2026-12-10: `nhi-hub-sync` and `nhi-hub-drift` in the `nhi-hub` pack, built by `packages/hub/scripts/build-registry.ts` (modelled on GhostGrant's, with the same command-shape guard), merged by `publish-registry.yml` and checked by `registry-drift.yml`. `nhi diff --drift` is new for it: only the access that grew, exit 3 when there is some.*
- [x] Okta for AI Agents in the Okta connector: registered AI agents (`GET /workload-principals/api/v1/ai-agents`, scope `okta.aiAgents.read`, `Link` `after` paging) become `kind: ai-agent` identities with their status, their owners (user or group) as owner where the response carries them, and their linked app as a link; agent credentials as key ids and dates only, never key material. File mode first (an `ai-agents.json` page); the live pull is opt-in per instance, because the API is Beta, needs the Okta for AI Agents subscription and lists the SUPER_ADMIN role for the read, which the `source-okta` docs page says. Done when a fictional fixture plants an active agent with no owner that `nhi-orphans` reports, the contract test fails on any call outside that path, and `npm run lint`, `npm test` and `npm run build` pass. (source: https://developer.okta.com/docs/api/secures-ai/openapi/secures-ai-workload-principals/secures-ai-workload-principals/agentregistration, read 2026-12-11; https://www.okta.com/blog/ai/okta-for-ai-agents-general-availability/, 2026-04-30) *Done 2026-12-14, with one change: the reference's own schema puts no owner on an agent. Owners sit on AI agent providers, whose free-form configuration can hold the provider's credentials, so providers are on the deny list and every agent's owner is unknown: `nhi-orphans` reports the planted active agent as `owner-unknown`. Keys are `jwk/<id>` credentials typed `other` (public keys, so Credential Age doesn't age them); staged and inactive agents are disabled; the sign-on app, when listed, is `used-by` the agent.*

### 🧰 New tools

One item per tool the org pipeline handed this suite (its ledger row says `handed-off`), queued by
the suite roadmap routine and built as `tools/<name>/`: the build plan's first usable version, its
demo page and its docs-site pages. Picked before anything else.

- [x] **New tool: `env-isolation`**: flags an identity, grant or credential that works in both production and a non-production environment, the one OWASP NHI Top 10 risk no analyzer covers (OWASP NHI8). Spec: [`docs/ideas/env-isolation.md`](ideas/env-isolation.md). — done 2026-12-18: `tools/env-isolation/` (engine, `nhi-env-isolation` CLI, four rules, tests, static demo at `/env-isolation/`), run by `nhi mcp`; listed in the hub docs on the docs site. The spec's test, demo and docs items are in; further slices need a tool routine.
- [ ] **New tool: `federation-trust`**: flags cloud roles and apps whose OIDC or cross-account trust lets more than the intended pipeline sign in, such as a wildcard or missing subject (OWASP NHI6). Spec: [`docs/ideas/federation-trust.md`](ideas/federation-trust.md).

### 📣 Publish

- [x] Schema v0.2 published beside v0.1 at `ai-automation-tools.dev/schemas/agent-inventory/v0.2.json` *Done 2026-12-10.*
- [x] npm release: `@nhi-toolkit/core` 0.1.0 published to npm (`npm run build -w packages/core`, then `npm publish packages/core/dist`; npm staged publishing, approved with 2FA) *Done 2026-12-10.*
- [x] npm release of the hub (`nhi`) and the ten analyzers as `@nhi-toolkit/*` 0.1.0 (`npm run build`, `npm run build:npm` stages each in `npm-dist/`, then `npm stage publish` and a 2FA approval) *Done 2026-12-10.*
- [-] Stamp the demo build on the demo root: a `<meta name="build">` tag set to the commit SHA at deploy time, as Incubate's boilerplate does. `pages.yml` already stamps `hub/` and `scope-drift-trimmer/` (`__BUILD_SHA__`), but `https://nhi-toolkit-demo.ai-automation-tools.dev/` carries none, so `Get-SurfaceDrift.py` reports the demo as having no build stamp. Done when `Get-SurfaceDrift.py` shows the nhi-toolkit demo `current` after a deploy — 2026-12-27: `site/index.html` carries the placeholder, `pages.yml` fills and checks it; tick once `Get-SurfaceDrift.py` shows `current` after the merge deploys

### 🌱 Growth

- [x] New NHI tools arrive only through this roadmap, as `tools/<name>/` — done 2026-12-10: the org pipeline no longer folds repos into the suite; incubate hands a suite idea off and this file's routine queues it under *New tools*

### 🔭 Later (triggers, not phases)

- [ ] SQLite store (`node:sqlite`), when a merged load takes more than about 2 s, there are more than about 50k identities, or someone needs history queries
- [ ] `nhi serve` (localhost HTTP reusing the MCP handlers), when someone asks for a dashboard or a ServiceNow pull
- [ ] `mcp-source` connector calling named read tools only, when a system's only interface is MCP
- [ ] Cartography import connector reading its export
- [ ] ServiceNow as a sink (CMDB export)
- [ ] `nhi export --format scim`
- [ ] Schema v1 frozen, once two PAM connectors and one IGA connector use v0.2
- [ ] Postgres or a hosted edition: a charter change, decided first 🔒 Needs owner

---

<p align="center">
  <a href="README.md">← Docs home</a> ·
  <a href="CHANGELOG.md">Changelog →</a>
</p>
