# AGENTS.md: GhostGrant

Orders for work in `tools/ghost-grant/`. The suite root [`AGENTS.md`](../../AGENTS.md) holds the
shared stack, verify, standards, "done" and docs-site rules; this file adds what's GhostGrant's own.

## What GhostGrant is

A local CLI that verifies a retired AI agent's credentials are actually dead. A YAML manifest names
each credential the agent held (provider, type, identifier; never the secret); `ghostgrant check`
asks each provider's own introspection endpoint whether it still works, re-asks over time, and alerts
when one flips from dead back to alive. Full spec: `docs/product/spec.md`. Slice order:
`docs/product/build-plan.md`. Work queue: `docs/ROADMAP.md`.

## Rules

- **ADR-001: TypeScript on Node.js**, so the CLI and the static demo share one report type. Don't
  introduce a second language.
- **Read-only, always.** Adapters call introspection endpoints (`GET /user`, `auth.test`, STS
  `GetCallerIdentity`). Nothing here calls an endpoint that changes state at a provider.
- **Unknown is not dead.** A timeout, 5xx or rate limit is reported as `unknown` and never counts
  toward a clean report.
- **Zero stored secrets.** The manifest holds identifiers only. Never write a raw credential to disk,
  a record, a report, a log line, an error message or a test snapshot, including in `--live` mode. If
  an input looks like a raw secret, refuse it without echoing it.
- HTTP is Node's built-in `fetch`, injected into each adapter (with the clock) so tests mock it. Every
  adapter is proven against mocked HTTP; no test needs a live credential or network access, and CI has
  neither.
- The build plan's ugly cases are tests: malformed manifest, provider timeout, rate limit, empty
  decommission record.
- The demo page lives in `site/` and imports the report type from `src/`. `site/demo-report.json` is
  `buildReport` run on `site/demo-record.json`, and `site/demo-inventory.json` is `exportInventory` run
  on that record; `tests/site.test.ts` fails if they drift.
- The inventory schema, its validator and `looksLikeSecret` come from `@nhi-toolkit/core`; a schema
  change is suite work on the root roadmap.
- `registry/` templates may run only the built CLI's `check --live` or `report --json`.
  `publish-registry.yml` mirrors the catalog into `nhi-toolkit-site`, merged with the suite's other
  catalogs; `build-registry.ts --published` is the one build step that reaches the network, and it
  only reads.

## Won't (this version)

Carried from the spec. If a roadmap item seems to need one of these, stop and flag it.

- **Any hosted backend, dashboard or billing.** Local CLI only; the demo is static.
- **Signed or cryptographically attested reports.** The report never claims to be audit-grade or
  compliance evidence.
- **Auto-rotation or revoke integrations.** GhostGrant never holds write or destructive credentials.
- **Any provider beyond the five named** (GitHub, AWS IAM, Slack, Okta, Google Workspace).

## Docs site

The GhostGrant group on the suite docs site. **A change needs a docs update** when it adds or changes
behaviour a user sees; fixes a bug the pages describe, work around or list as a limit; adds, renames
or removes a command, flag, manifest field, exit code, file location, environment variable or
provider; or changes the security model. Refactors, tests and changes no user can notice need none.

| Page | Covers |
|:---|:---|
| `docs/index.html` | The suite intro: one card per page, grouped by tool |
| `docs/ghost-grant-manifest.html` | `decommission`, the manifest fields and rejection rules, `$GHOSTGRANT_HOME`, records and `alerts.log` |
| `docs/ghost-grant-checks.html` | `check --mock`/`--live`, token pairing, each adapter's alive/dead/unknown mapping, re-check windows, flip alerts, exit codes, the Cronsole templates |
| `docs/ghost-grant-reports.html` | `report`, `--json` and the `Report` type, the verdicts |
| `docs/ghost-grant-inventory.html` | `import`, `export --format inventory`, fingerprint pairing |
