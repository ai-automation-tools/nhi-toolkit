<h1 align="center">📋 GhostGrant Changelog</h1>

<p align="center">
  <em>What changed in GhostGrant, newest first.</em>
</p>

<p align="center">
  <a href="ROADMAP.md"><img src="https://img.shields.io/badge/plan-ROADMAP-8B5CF6?style=for-the-badge" alt="Roadmap"></a>
  <a href="README.md"><img src="https://img.shields.io/badge/↩-docs-6B7280?style=for-the-badge" alt="Docs home"></a>
</p>

---

Entries that close a roadmap item carry the roadmap phase in italics.

## Unreleased

- `ghostgrant check --live` asks AWS about IAM access keys through STS `GetCallerIdentity`: a caller identity is alive, `InvalidClientTokenId` or `ExpiredToken` is dead, anything else (throttling and `SignatureDoesNotMatch` included) is unknown. An AWS key goes on one stdin line, `<access key ID>:<secret access key>`, then `:<session token>` if it's temporary; the secret signs the request and is never sent, and an incomplete line is unknown without a request. Imported AWS keys also pair by access key ID, which is the fingerprint the hub writes, and a manifest or inventory holding a whole key line is refused. Commercial AWS only. *Fast-follow slices*
- The upstream check queued the move off Node 22 (end of life 2027-04-30) for CI and Pages, and added `docs/UPSTREAMS.md` rows for the npm package and the agent skill format. *Upstream*
- The demo page has a Light/Dark switch, saved as `ghost-grant.theme` and applied before the page paints, and its footer links the GhostGrant homepage and ai-automation-tools.dev. *Demo*
- The demo's fictional agent also held a Slack bot token, so the page shows both providers GhostGrant checks. Its downloadable inventory now says `platform: other`, as the export does for an agent with more than one provider. *Demo*
- The demo page carries `<meta name="build">` with the commit it was deployed from: `site/index.html` holds a `__BUILD_SHA__` placeholder that the suite's Pages workflow fills in, so a stale deploy can be told from a current one. A test pins the placeholder. *Demo*
- `@nhi-toolkit/ghost-grant` 0.1.1: the npm page's README now installs from npm (0.1.0 shipped the pre-release README). No code change.
- *Publish and promote* On npm as `@nhi-toolkit/ghost-grant` 0.1.0 (`npm install --global @nhi-toolkit/ghost-grant`; the command is still `ghostgrant`). The workspace package takes that name.
- The README no longer links AI Security Command Center under Related repositories or names it on the *Suite inventories* row: the repo was archived 2026-12-10.
- `ghostgrant import` also reads the inventory schema v0.2 draft (`packages/core`), and `ghostgrant export --format inventory` writes v0.2 when any record came from a v0.2 document, so its fields round-trip; otherwise it still writes v0.1. A test covers the round trip.
- The inventory schema, its validator, `looksLikeSecret` and `strings` come from the suite's `packages/core` (`@nhi-toolkit/core`); `schemas/` and the tool's own validator are gone. Messages read as before, except that an email now needs a dot in its domain (Scope Drift Trimmer's rule), so both tools accept the same documents.
- The README no longer links CloakScan under Related repositories: the repo was archived 2026-12-09.
- The GitHub adapter asks on REST API version `2026-03-10` instead of `2022-11-28` (supported until March 10, 2028). None of that version's breaking changes touches `GET /user`, so 200 is still alive and 401 dead; a test pins the header, and another that a `410 Gone` (what a retired version answers) is `unknown`. `docs/UPSTREAMS.md`'s GitHub row matches. *Charter and scheduling*
- The suite homepage's Resources link README › Responsible use, closing that item. *Charter and scheduling*
- Roadmap: ticked **Cronsole catalog**, already true: the catalog publishes to `nhi-toolkit-site`, the drift check is green daily, and the suite homepage's Schedule it section links the `ghost-grant` pack in Cronsole's gallery. *Charter and scheduling*
- How to use GhostGrant moved to the suite's docs site, https://nhi-toolkit.ai-automation-tools.dev/docs/: four pages in its GhostGrant group (Manifest format, Checks and alerts, Reports, Suite inventories) on a new NHI Toolkit docs section. `docs/manifest.md` and `docs/inventory.md` are gone, the README's Live checks, Re-checks and alerts, Reports and Suite inventories sections became one Docs section, every link points at the pages, and `AGENTS.md` has a *Docs site* section with the page map. *Charter and scheduling*
- The Cronsole catalog is published at `nhi-toolkit.ai-automation-tools.dev/registry/`, merged with Scope Drift Trimmer's; the homepage is the suite's, and `ghost-grant.ai-automation-tools.dev` forwards to it.
- The upstream check queued the move to GitHub REST API version `2026-03-10` (`2022-11-28` is supported until March 10, 2028) and recorded the Pages and ESLint rows as checked. *Upstream*
- `CLAUDE.md` is gone: Claude Code reads `AGENTS.md` directly.

**Docs**
- Roadmap: ticked **Agent skill**, which PR #34 delivered at `skills/ghost-grant/SKILL.md`. *Docs and agents*
- Roadmap: **Mark short-lived tokens** at the end of the fast-follow slices. From the 2026-11-27 roadmap refresh: since October 2026 every GitHub App installation token is the new stateless `ghs_` format, still expiring in an hour, and Slack's rotating tokens expire in 12; checked at 24h or later they always read dead, which says nothing about the App key or refresh token behind them.
- ROADMAP: ticked the deploy key item: deploy key with write access on `ghost-grant-site`; its private half is `SITE_ORG_DEPLOY_KEY` in this repo's `registry-publish` environment, which only `main` can use, so the publish workflow must set `environment: registry-publish`.
- Roadmap: the catalog question is decided (2026-11-22, Mike). The Cronsole catalog ships a weekly `ghostgrant report <agent> --json` template beside the daily re-check.
- README › Responsible use: check only agents you retired and may test, `--live` sends each token once to its own provider and stores nothing, tokens never go in a manifest, and a report isn't compliance evidence.
- The docs hub links `docs/UPSTREAMS.md`, which no page linked before.
- Roadmap rechecked against the org's 2026-11 requirements. The intro names the routine instead of its days and the badges say public. New groups: Charter and scheduling (Responsible use, a `check` exit code a scheduler can act on ahead of a Cronsole catalog, fingerprint pairing for live tokens, current Actions and ESLint), Demo (build stamp, Slack, house style) and Docs and agents (a re-check lifecycle diagram, an agent skill). Owner questions on Slack `token_expired` and a weekly report template are queued as `🔒 Needs owner` items.
- Custom subdomain ticked: since graduation the homepage serves at `https://ghost-grant.ai-automation-tools.dev/` (ghost-grant-site) and the demo at `https://nhi-toolkit-demo.ai-automation-tools.dev/ghost-grant/`. *Publish and promote*
- The README's related repositories table links CloakScan, the org's other agent-security tool.
- The README's related repositories table links AI Security Command Center, and the inventory format page shows how its `export --format inventory` output reaches `ascc inventory --import`.

**Changed**
- ESLint 10 (`eslint` 10.15, `@eslint/js` 10.0, `typescript-eslint` 8.73), and the workflows on `actions/checkout@v7`, `actions/setup-node@v7`, `actions/upload-pages-artifact@v5` and `actions/deploy-pages@v5` (Node 24 runtime). `docs/UPSTREAMS.md` pins match. CI and the Pages deploy passed on `main` after the merge (22e5766). *After public release*
- Slack's `token_expired` now counts as dead, as Mike decided on 2026-11-16: a token Slack refuses as expired no longer keeps a report from coming back clean. Slack's `auth.test` docs list the error as "Authentication token has expired." *After public release*

**Added**
- Cronsole template catalog (Registry v1) in `registry/`, built by `node scripts/build-registry.ts`: pack `ghost-grant` with a daily `ghost-grant-recheck` (`printenv <token variables> | ghostgrant check --live`, tokens from task secrets, exit `2` on a flip) and a weekly `ghost-grant-report` (`ghostgrant report <agent> --json` to a file). LF bytes with a sha256 index; `--check` runs in CI and `tests/registry.test.ts`, and fails when a template runs anything but those two commands. `publish-registry.yml` mirrors `registry/` into ghost-grant-site on `main`, `registry-drift.yml` checks the hosted copy daily, and README › Schedule it with Cronsole links each template's gallery page. *After public release*
- Agent skill `skills/ghost-grant/SKILL.md`: teaches a coding agent in any repo to build GhostGrant from source, write a manifest, run `decommission`, `check --mock`/`--live` (tokens piped on stdin, never pasted into chat), `report`, `import` and `export`, read the exit codes and verdicts, and schedule the re-checks. The README's folder table links it.
- `ghostgrant check` exits `2` when the run writes a new `ALERT` (dead to alive), `0` when it doesn't (including nothing due), and `1` on error, so cron or Cronsole can notify on a flip. README › Re-checks and alerts lists the codes. *After public release*
- Agent Security Suite inventory format (schema v0.1, vendored unedited in `schemas/`). `ghostgrant import <inventory.json>` records each retired GitHub, Slack, AWS or Okta identity and says why it skipped the rest; `check --live` pairs an imported credential with its stdin token by fingerprint. `ghostgrant export --format inventory` prints every record as an inventory: the latest dead answer as `lastVerifiedDeadAt`, a `critical` `ghost-grant/credential-still-live` finding for a credential that still answers alive, and other producers' findings and `x` keys unchanged. Every read and write is validated against the schema, and an invalid file exits non-zero naming the first error without quoting it. The demo page links its sample as `demo-inventory.json`. No new dependency: a small validator covers the keywords the schema uses. *After public release*
- Slack adapter. `ghostgrant check --live` now asks Slack's `auth.test` for any `slack` credential with a matching token on stdin: `ok: true` is alive, `invalid_auth`, `token_revoked` or `account_inactive` is dead, and any other error, a 429, 5xx, timeout or non-JSON body is unknown. The token goes only in the `Authorization` header and is never printed or stored. *After public release*
- `docs/UPSTREAMS.md` and `.github/dependabot.yml`: the upstream worklist for the biweekly upstream check, and weekly grouped minor/patch Dependabot updates for npm and GitHub Actions.
- Release gate *Live demo* ticked: the demo serves at `https://nhi-toolkit-demo.ai-automation-tools.dev/ghost-grant/` (the old `ai-automation-tools.dev/ghost-grant/` path redirects there). *Public release*
- Pages workflow (`.github/workflows/pages.yml`): every push to `main` builds the demo page and deploys it with `actions/deploy-pages` to `https://ai-automation-tools.dev/ghost-grant/`. The page now opens with the org source bar (a demo notice and a View source link to this repo), a test checks the bar and that the page loads nothing from another host, and the README hero links the demo.
- `SECURITY.md`: report vulnerabilities privately through GitHub, what's in scope (a secret reaching disk or output, a token sent to the wrong host, a false `dead` or `clean`), and a note that every token-shaped fixture in the repo is fake. A full-history `gitleaks` scan came back clean. *Public release*
- CI workflow: `npm ci`, `npm run lint`, `npm test` and `npm run build` on every push to `main` and every PR, with `permissions: contents: read`. Its first run on `main` passed. *Public release*
- Static demo page in `site/`. It renders a bundled report for a fictional retired agent, `triage-bot`, with three made-up GitHub credentials checked at every window and one dead-to-alive flip, using the CLI's own `Report` type so the page can't drift from `ghostgrant report --json`. `npm run build` also builds the page into `_site/site/`, and a test rebuilds the bundled JSON from its demo record with `buildReport` and compares the two. Not hosted yet. *Build*
- `ghostgrant report <agent>`. Prints a dated plain-text report of every check for one agent (each credential, each window, when it was asked and what came back, flips marked) and a one-line verdict: `clean`, `dead-so-far`, `unknown`, `alive`, `flipped` or `not-checked`. Live checks by default, `--mock` for the mock ones, `--json` for the same data as the exported `Report` type. An unknown agent name fails without echoing anything shaped like a token. *Build*
- Re-check windows and flip alerts. `ghostgrant check` runs each record's due window (at decommission, then 24h, 7d, 30d and 90d), skips records with nothing due and says when the next check is, and asks again about any `unknown` answer. A credential that goes from dead to alive prints an `ALERT` and is appended to `$GHOSTGRANT_HOME/alerts.log`. Results are stored on the record, mock and live kept apart. *Build*
- GitHub adapter. `ghostgrant check --live` reads tokens from stdin, pairs each with a recorded credential by prefix, and asks GitHub's `GET /user`: 200 is alive, 401 is dead, and a timeout, 5xx or rate limit is unknown. Tokens are never printed or stored. `check` now needs `--mock` or `--live`. *Build*
- `ghostgrant decommission <manifest.yaml>` validates a manifest, refuses anything shaped like a raw secret without echoing it, and writes a record with a timestamp and the manifest's SHA-256. `ghostgrant check --mock` prints canned alive/dead for every recorded credential. Manifest format in `docs/manifest.md`. New runtime dependency: `yaml`. *Build*

**Fixed**
- The GitHub adapter's timeout uses a plain `setTimeout` instead of `AbortSignal.timeout`, whose timer is unref'd: on Node 22 a request holding nothing else open let the process exit before the timeout fired. The first CI run caught it as two cancelled tests.

**Changed**
- Moved to the org folder layout: the agent instructions are in `AGENTS.md` now (Codex, Gemini CLI and opencode read it), and `CLAUDE.md` is a bare `@AGENTS.md` import for Claude Code. The test folder is `tests/` instead of `test/`, with every path that named it updated.

**Docs**
- README checked command by command against the build: quick start, live checks, reports, every flag and the manifest rules all behave as written. The Won't list is its own section now (no revoke, no signed reports, no hosted service, no sixth provider), the quick start mentions `--help`, `--version` and `$GHOSTGRANT_HOME`, and the folder table lists `SECURITY.md` and the CI workflow. *Public release*
- 2026-10-19: release scope cut to the MVP (pipeline change, Mike). The Slack and AWS IAM adapters (Slices 2 and 5) moved below `## After public release`, so the first release covers GitHub end to end; the demo-safety and README-hero items folded into the live-demo item; the routine now runs Tue/Thu/Sat and batches up to six `small` items. No item dropped.
- 2026-10-19: the roadmap moved onto the lab's roadmap standard: `now` and `stage` badges, an intro naming the Ghost-Grant Weekly Roadmap routine, the Build section split into one heading per build-plan slice (Slices 0 and 1 marked done), done notes moved to the end of each item (`— done YYYY-MM-DD: …`), and Monetize renamed Revenue. No items added or dropped, and every state is unchanged.

## 2026-10-04

**Added**
- Project scaffold: a TypeScript CLI that answers `--help` and `--version` and nothing else yet, with `npm run build`, `npm test` and `npm run lint` all passing.
- MIT license.

**Docs**
- Root README, docs hub, roadmap with release gates, and this changelog.
- The product spec and build plan, copied from the business plan into `docs/product/`.
- `CLAUDE.md` for the weekly roadmap agent.

---

<p align="center">
  <a href="README.md">← Docs home</a> ·
  <a href="ROADMAP.md">← Roadmap</a>
</p>
