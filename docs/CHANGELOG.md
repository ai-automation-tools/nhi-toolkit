<h1 align="center">📝 Changelog</h1>

<p align="center">
  <em>Suite-wide changes. Each tool's own changes are in <code>tools/&lt;tool&gt;/docs/CHANGELOG.md</code>.</em>
</p>

---

## 2026-12-10

- Roadmap: the schema v0.2 follow-up item no longer asks AI Security Command Center to accept v0.2; ASCC was archived 2026-12-10.
- *Hub Phase 4* Okta live connector: `nhi sync okta:<name>` pulls service apps, their scope grants, 90 days of System Log for them and API-token metadata, read-only, paged by Link header, with an OAuth access token or an SSWS API token by reference; `credentials/secrets` and `lifecycle/newSecret` are refused. The Okta mapper reads API-token metadata as `api-key` identities (owner: the admin who made it; use grade `none`); Scope Drift Trimmer's v0.1 import writes that kind as `other`. The read-only client gains Link-header paging and honours Okta's `x-rate-limit-reset`. Built from Okta's public API reference and fictional pages; not yet run against an org.
- *Hub Phase 3* Hub demo at `/hub/` on the demo site: three fictional sources (Entra ID, a Safeguard vault, an IGA over SCIM) linked by the hub's own code, with `svc-invoice-export` shown on first load as privileged, vaulted nowhere and owned by a leaver. The page is built at deploy time; the browser runs no inventory code.
- *Hub Phase 3* Two analyzers: `tools/unvaulted-privileged` (privileged identities holding a secret no PAM vault holds, OWASP NHI7) and `tools/orphan-owner` (no owner, an owner who has left, owner conflicts, OWASP NHI1). Both read an `nhi export`, and `nhi mcp`'s `list_findings` and `run_analyzer` include them. Schema v0.2 draft: optional `owner.active`, false for a leaver; the SCIM mapper fills it, and the owner's email, from the owner's own record.
- *Hub Phase 3* Ownership precedence: when linked records name owners, the hub's view takes the IGA's, then the PAM's, then the directory's (order set by `ownership` in `$NHI_HOME/config.json`), records which source it used, and keeps disagreements as owner conflicts.
- *Hub Phase 3* Cross-source links: identities from different sources that share an exact correlation key (`appid:`, `dn:`, `sid:`, `pam:`, `email:`, `upn:`) are linked in the hub's view, as `vaulted-by` a PAM record, `governed-by` an IGA record or `same-as`; records are never merged. `nhi mcp`'s `get_linked` shows them. A SCIM map can name extra key attributes under `keys`.
- *Hub Phase 3* One Identity Safeguard connector, file and live (`nhi sync safeguard:<name>`): vaulted accounts with exact correlation keys, and A2A registrations as the workloads that retrieve them. Every live read carries a `fields=` allowlist, credential-retrieval paths are refused, and a page that holds an `ApiKey` stops the sync. Built from One Identity's public `safeguard-ps` module and fictional pages; not yet run against an appliance.
- *Hub Phase 3* Entra ID live connector: `nhi sync entra:<name>` pulls service principals, app role assignments, delegated grants, applications, federated credentials, the sign-in report and Entra Agent ID agent identities from Microsoft Graph, read-only, and builds the same snapshot file mode does. The Entra mapper now reads applications (their credentials join the service principal; never the secret text or hint), federated credentials and agent identities (kind `ai-agent`). Built from Microsoft Learn and fictional fixtures; not yet run against a tenant.
- *Hub Phase 3* Live-pull groundwork: one read-only HTTP client (GET plus listed token POSTs, https to the instance's hosts, credential-retrieval paths refused, deadline, 429/503 retry with Retry-After and jitter, header-free errors), `env:`/`cmd:` credential references resolved at call time, `$NHI_HOME/config.json` per instance, `nhi sync <instance>` without `--from` for connectors that can pull, and a recording fake for connector contract tests. The `nhi mcp` entry and the snapshot writer moved to their own modules so the MCP process loads no connector, client, resolver or writer.
- *Hub Phase 2 (done)* `scim` connector: SCIM 2.0 `/Users` and `/Groups` list-response pages, with a `scim-map.json` that says which records are NHIs, their kind and their owner attribute; group membership becomes grants and emails become correlation keys. A fictional IdentityIQ-style fixture. Core's `Mapper` gains optional `missing()`: a sync missing a page is stored as partial and never reports removals.
- *Hub Phase 2* `csv` connector: `nhi sync csv:<name> --from <folder>` reads CSV files through a `csv-map.json` that maps columns to identity, owner, grant and use fields (unmapped columns never read). Fictional fixture with a planted ownerless, dormant admin account.
- *Hub Phase 2* `nhi mcp`: the inventory over MCP (stdio), read-only, on `@modelcontextprotocol/server` v2. Ten tools (`list_sources`, `search_identities`, `get_identity`, `get_linked`, `list_grants`, `list_credentials`, `find_orphans`, `list_findings`, `diff_snapshots`, `run_analyzer`) and the resource `schema://agent-inventory`; `--instance` allowlist, pages of 50 (max 200, about 50 KB), secret-shaped strings redacted, every call in `~/.nhi/mcp-audit.log`, no sync tool and no network (tested). Hub Phase 2's done-when ("which NHIs have no owner?" over MCP from fictional files) is met.
- *Hub Phase 2* `nhi diff <connector>:<name> [from [to]]`: added, removed and changed identities, grants and credentials between two snapshots (the last two by default), use times counted apart, no removals after a partial sync; `--json` for the full result.
- Roadmap: new NHI tools now arrive only through this roadmap. The suite roadmap routine `nhi-toolkit-roadmap` works it weekly, queues ideas the org pipeline hands off under a new *New tools* section and builds each as `tools/<name>/`; the pipeline no longer folds repos into the suite.
- *Hub Phase 2* `packages/hub`, CLI `nhi`: `nhi sync <connector>:<name> --from <folder>` reads AWS, Entra ID or Okta export pages through core's mappers into a schema v0.2 snapshot under `~/.nhi/snapshots/` (owner-only, append-only, last 30 kept; nothing written on a foreign page, a secret-shaped value or a schema failure); `nhi list` with filters and `--orphans`, `nhi show` and `nhi export` read the newest snapshot of every source. Core gains `EXPORT_TIME_FILE`/`exportedAt` and `NOTES_KEY`. Tests run with outbound connections blocked.
- *Hub Phase 2* Schema v0.2 draft in `packages/core/schema/`, beside v0.1 and unpublished: `platform` is a pattern, three new `kind`s, identity `source`, `correlationKeys`, `links`, `provenance` and `usageLevel`, credential `managedBy`, `vaultRef` and `rotationPolicy`, document `syncs`, finding `owaspNhi`, all optional. Core's validator picks the schema by `schemaVersion`, and both analyzers read 0.1 and 0.2.
- *Hub Phase 1* The AWS, Entra and Okta mappers moved from Scope Drift Trimmer to `packages/core/src/sources/`, behind core's `Mapper` interface; what they read that the schema can't hold yet is core's source-neutral `SourceNotes`. Hub Phase 1 is done.
- *Hub Phase 0* [ADR-002](decisions/adr-002-live-inventory-hub.md) re-centres the suite on one inventory of every non-human identity: a hub (`packages/hub`, CLI `nhi`) with read-only live connectors, credentials by reference, file mode the default, self-hosted only; the two tools become its first analyzers and stay offline. Scope Drift Trimmer's ADR-001 is marked amended.
- *Hub Phase 0* The roadmap is now the hub's: Hub Phases 0 to 4 and the triggers that wait for a user. The done Phases 1 to 3 collapse to one line each. The Growth item "one `nhi` command, once a third tool makes two bin names a nuisance" is removed: the hub's `nhi` replaces it.
- *Hub Phase 0* The README tagline, root `package.json` description, `AGENTS.md` and docs index lead with the inventory, call the tools analyzers, and say the hub isn't built yet.
- *Hub Phase 1* `packages/core` (`@nhi-toolkit/core`) holds the suite's one inventory schema, its one validator, its types, `readJson`/`isoTime` and `looksLikeSecret`/`strings`/`clean`. Both tools' vendored `schemas/` copies and GhostGrant's own validator are gone; the two validators' email rules disagreed, and the stricter one (a dot in the domain) won. The Scope Drift Trimmer demo loads core through an import map. Root `build` runs with `--if-present`, since core has no build step.

## 2026-12-09

- Roadmap: Phase 2 marked done (2026-12-07) and the badge moved to after public release.

## 2026-12-07

- `docs/README.md` indexes the suite docs and each tool's, and the root README links it and ends on a Docs · Security · License footer, as the org layout asks.

## 2026-12-04

- *Phase 2* One suite homepage, `nhi-toolkit.ai-automation-tools.dev`, replaces the two tool homepages, which forward to it. One Cronsole catalog there: `publish-registry.yml` merges both tools' `registry/`, and each tool's drift check compares only its own entries.
- *Phase 2* Repo renamed `nhi-toolkit`; demos live at `nhi-toolkit-demo.ai-automation-tools.dev` with HTTPS; both tool homepages point here; `scope-drift-trimmer` archived. *Phase 3* Routines, landing page, apex, org docs, favicons and agent-skills follow the move.
- *Phase 1* Folded Scope Drift Trimmer into this repo with its history, as `tools/scope-drift-trimmer/`,
  and moved GhostGrant to `tools/ghost-grant/`. npm workspaces with one lockfile; one CI over both
  tools on Ubuntu and Windows; one Pages site with both demos under `/<tool>/` and an index.
  GhostGrant's Cronsole templates point at the new path (0.2.0).
