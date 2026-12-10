# ADR-002: One inventory hub with read-only live connectors; the tools become analyzers

**Status:** accepted 2026-12-10 · **Reversibility:** two-way for live mode (file mode stays the
default), one-way for the shared core · **Amends:** Scope Drift Trimmer's
[ADR-001](../../tools/scope-drift-trimmer/docs/decisions/adr-001-typescript-core-file-import.md)

## Context

- The suite was two analyzers, Scope Drift Trimmer and GhostGrant, each reading what the user
  exported and each vendoring its own copy of the inventory schema and its own validator. The two
  validators had already drifted: one required a dot in an email domain, the other didn't.
- The job users bring is bigger: one inventory of every non-human identity (service accounts, app
  registrations, bots, API keys, AI agents, vaulted privileged accounts) from the PAM, IGA, cloud
  and SaaS systems that already know them, with who owns each one, what it can do, when it was
  last used and how sure we are.
- ADR-001 and the org charter say a tool never holds a credential and never calls the network.
  A live inventory has to do both.

## Decision

1. **One core.** `packages/core` (`@nhi-toolkit/core`) holds the one copy of the inventory schema,
   its one validator, its types and the hygiene helpers (`looksLikeSecret`, `clean`). It stays
   browser-safe, so the demos import it as ADR-001 intended. No tool vendors a copy.
2. **A hub, `packages/hub`, CLI `nhi`.** It syncs sources into JSON snapshots on the user's
   machine, links records of the same account across sources, and serves the result to people
   (`nhi list|show|diff|export`), to the analyzers (inventory JSON) and to AI agents (`nhi mcp`).
   The repo and site keep the name NHI Toolkit; "the hub" is the core function.
3. **Live pulls are allowed, read-only, opt-in per connector. File mode stays the default** and the
   demo path: every connector reads the same pages from disk with `--from <dir>`.
4. **Credentials by reference only.** The config holds `env:NAME` or `cmd:<command>`, resolved at
   call time and never written to disk, a log or a snapshot. Prefer managed identity or workload
   federation where a source supports it.
5. **Analyzers stay offline.** `tools/*` read inventory JSON and write findings; only
   `packages/hub` pulls inventory over the network. GhostGrant's liveness probes stay in
   GhostGrant: they test whether a token works, they don't list accounts.
6. **Self-hosted only.** The hub runs on the user's machine or their own server. A hosted edition
   would be a separate charter decision and a separate product.

### Rules every connector follows

| Concern | Rule |
|:---|:---|
| **Read-only, enforced in code** | `get()` refuses any method but GET, except POST URLs a connector lists in `readPosts` (token endpoints, Slack `auth.test`). Each connector lists `denyPaths` for credential-retrieval endpoints (Okta `credentials/secrets`, PAM checkout and retrieve, Vault KV). Where a source returns more than asked for, the connector requests an explicit field allowlist. The mapper drops any field `looksLikeSecret` matches. A contract test runs every connector against a recording fake and fails on any other call or field. A source that needs its vendor's SDK to sign requests (AWS) gets no host in the fetch client and an SDK middleware that refuses every operation but the connector's listed reads before a request is built (added 2026-12-10) |
| **No secret values, ever** | Credential metadata only: type, fingerprint or key id, created, expires, rotated, last used |
| **Two modes, one mapper** | `nhi sync <instance>` pulls live; `nhi sync <instance> --from <dir>` reads the same pages from files. The docs give the export command for each source |
| **HTTP** | A deadline per call, retry on 429 and 503 honouring `Retry-After` with jittered backoff (5 tries at most), a host allowlist per instance, auth headers stripped from every error |
| **Sync** | A full sync every run. Every sync records `complete`, counts and errors; a partial sync never reports deletions |
| **Usage grade** | Each connector declares a ceiling: `per-grant`, `per-identity`, `proxy` or `none`. A PAM checkout or session is `proxy`: a retrieved password doesn't prove the account was used |
| **Hostile text** | Names and descriptions from sources go through `clean()`; they will reach a model through MCP |
| **Provenance** | Connectors are written from public vendor docs and fictional fixtures only. Each connector PR names the doc pages it used, and a connector is "doc-built" until someone runs it against a tenant they own |

**Definition of done for a connector PR:** the mapper with fictional fixtures; the contract test
(schema-valid, stable ids across two runs, no extra calls); a docs page with the least-privilege
role, an export recipe and the gotchas; the usage grade; one planted-problem fixture.

### Store, correlation and the MCP server

- **Store:** append-only JSON snapshots, `~/.nhi/snapshots/<instance>/<syncedAt>.json`, owner-only
  file permissions. SQLite only when a merged load takes more than about 2 s or there are more
  than about 50k identities.
- **Link, don't merge.** One record per source. Mappers emit exact correlation keys (`sid:`, `dn:`,
  `upn:`, `pam:<asset>/<account>`, `appid:`, `email:`); equal keys make `same-as`, `vaulted-by`,
  `governed-by` and `used-by` links. Fuzzy matches are analyzer findings, never links.
- **Ownership precedence:** IGA-certified owner, then PAM owner, then directory owner or sponsor,
  then tags. The winner is recorded in provenance; a disagreement is an `owner-conflict` finding.
  `owner: null` ("none") stays distinct from an absent owner ("unknown").
- **`nhi mcp` is read-only and makes no network call.** It never imports the connectors or the
  secret resolver, opens the store read-only, scans every response with `looksLikeSecret`,
  honours an `--instance` allowlist tools can't widen, pages its answers, writes nothing to stdout
  but protocol, and does not expose `sync`. Its docs say plainly that an MCP client sends what it
  reads to its model provider.
- **Pull from REST, serve over MCP.** Connectors call each source's documented REST API, not its
  MCP server: those are built for conversations, several can write, and REST pulls can be tested
  from recorded fixtures.

## Options considered

1. **A local inventory hub in this repo, on the existing TypeScript core** (chosen).
2. **Build on Cartography.** It already ingests the main cloud and SaaS sources, but it is Python on
   Neo4j (a server before the first answer), carries no evidence grade or ownership model, and has
   no PAM or IGA ingestion. Worth a later import connector that reads its export.
3. **Stay file-import only.** Keeps the strongest security claim, but leaves the inventory to the
   user and can't keep it current.

## Consequences

- The inventory is a map of an estate's weak spots. It holds no secrets, but a list of unowned,
  privileged, unvaulted accounts is sensitive: snapshots are owner-only and the docs say so.
- Postgres, a web UI, an HTTP API (`nhi serve`) and any write-back each wait for a user who asks;
  the [roadmap](../ROADMAP.md) lists them as triggers, not phases.
- The schema grows additively as v0.2 (optional fields only) and is published beside v0.1; every
  reader accepts both. v1 is frozen only after two PAM connectors and one IGA connector use v0.2.

---

<p align="center">
  <a href="../README.md">← Docs home</a> ·
  <a href="../ROADMAP.md">Roadmap →</a>
</p>
