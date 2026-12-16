<h1 align="center">🗺️ Roadmap</h1>

<p align="center">
  <em>From a public, GitHub-first GhostGrant to scheduled re-checks, every provider the build plan names, and a first real user.</em>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/now-fast--follow-F59E0B?style=for-the-badge" alt="Now: fast-follow">
  <img src="https://img.shields.io/badge/stage-public_since_2026--11--03-2ea44f?style=for-the-badge" alt="Stage: public since 2026-11-03">
  <a href="README.md"><img src="https://img.shields.io/badge/↩-docs_home-6B7280?style=for-the-badge" alt="Back to docs"></a>
</p>

---

The GhostGrant roadmap routine (`ghost-grant-roadmap`) works this file top to bottom, one item
per run, as `roadmap/auto-` PRs: it takes the first open item that isn't `🔒 Needs owner` (or up
to six `small` ones), builds it and ticks it. **Every item above `## After public release` is a
release gate;** all of them were ticked when GhostGrant went public on 2026-11-03. Ticking an
item adds its line to the [changelog](CHANGELOG.md) and updates any doc it made stale, in the
same commit.

Markers: `- [ ]` open, `- [-]` claimed by a run in progress, `- [x]` done, `- [!]` blocked
(the reason follows on the line). `small` marks docs or config a run can batch, up to six
per PR (untagged means a feature, one per run); `🔒 Needs owner` marks one only the owner can do.

The slices come from [product/build-plan.md](product/build-plan.md). The Okta and Google
Workspace adapters (Slices 6 and 7) sit below the release line because the build plan's
own cut list says a v0.1 with GitHub, Slack and AWS is complete without them. Since 2026-10-19 the
release is an MVP on GitHub alone: the Slack and AWS adapters (Slices 2 and 5) moved
below the line too, so GhostGrant ships the whole check, re-check and report loop for one
provider first, and the README says which providers it supports. Every item
is verified against mocked HTTP responses. No item needs a live credential.

## 🧱 Slice 0: Walking skeleton (done 2026-10-08)

- [x] **Slice 0: walking skeleton.** `ghostgrant decommission <manifest.yaml>` parses a manifest listing each credential's provider, type and identifier (a visible prefix plus a salted hash, never the secret), and writes a local decommission record with a timestamp and the manifest's SHA-256. `ghostgrant check --mock` loads every record, answers each credential from canned responses, and prints alive/dead per credential. The manifest schema is documented in `docs/`. Tests cover a valid manifest, a malformed one (clear error, nothing written), an empty one, and a manifest that contains something shaped like a raw token (rejected, and the value never echoed). — done 2026-10-08 by ghost-grant-roadmap: manifest schema in `docs/manifest.md`, records under `$GHOSTGRANT_HOME`, 24 tests

## 🐙 Slice 1: GitHub adapter, end to end (done 2026-10-16)

- [x] **Slice 1: GitHub adapter.** First spend half an hour on GitHub's Credential Revocation API (changelog dated 2026-03-26) and record in the PR whether it gives a cleaner "is this token dead" answer than `GET /user`; use whichever is better. The adapter reports alive for a 200 and dead for a 401, and treats a timeout, a 5xx or a rate limit as "unknown", never as dead. Tests mock all of those with no live token. `--live` exists for a human to try by hand; `--mock` stays the default in tests. README documents it. — done 2026-10-16 by ghost-grant-roadmap: `GET /user` (the Credential Revocation API revokes, so it's out), tokens piped on stdin and paired by prefix, 35 tests

## ⏱️ Slice 3: Re-check engine and flip alert (done 2026-10-20)

- [x] **Slice 3: re-check windows and flip alert.** A record carries 24h, 7d, 30d and 90d windows. `ghostgrant check` re-checks every credential whose next window has passed and updates its status. A credential that goes from dead to alive writes an alert to a local alert log and prints it. Tests drive the clock: a record past 24h gets re-checked, one that isn't due is skipped, and a mocked dead-then-alive credential produces exactly one alert. — done 2026-10-20 by ghost-grant-roadmap: results stored on the record per window, mock and live apart; `unknown` is re-asked; alerts in `$GHOSTGRANT_HOME/alerts.log`; 42 tests

## 📄 Slice 4: Report generator (done 2026-10-22)

- [x] **Slice 4: report.** `ghostgrant report <agent-name>` prints a dated plain-text report and, with `--json`, the same data as JSON whose shape is a single exported TypeScript type. It lists every credential's result at every window checked so far. It makes no attestation or compliance claim. Tests cover an all-clean record, one with a flip, and an unknown agent name. — done 2026-10-22 by ghost-grant-roadmap: `Report` type in `src/report.ts`, live by default and `--mock` for mock checks, a one-line verdict where `unknown` is never clean, 47 tests

## 🖥️ Slice 8: Static demo dashboard (done 2026-10-24)

- [x] **Slice 8: static demo dashboard.** A static page under `site/` renders a report JSON file bundled with it: a fictional retired agent with GitHub credentials (the provider the first release supports) across all four windows, including one flip. The page imports the report type from Slice 4 so it can't drift from the CLI's output. `npm run build` also builds the page, and a test checks the bundled JSON against the type. — done 2026-10-24 by ghost-grant-roadmap: `site/app.ts` renders `site/demo-report.json` (built by `buildReport` from `site/demo-record.json`, which the test re-runs and compares), `npm run build` writes the page to `_site/site/`, 50 tests

## 🚦 Public release

- [x] `small` **CI.** `.github/workflows/ci.yml` runs `npm ci`, `npm run lint`, `npm test` and `npm run build` on push to `main` and on every PR, with an explicit `permissions: contents: read` block, and the latest run on `main` is green. — done 2026-10-29 by ghost-grant-roadmap: workflow added 2026-10-27; its first run on `main` (run 40727302398, push of 48a2a53) passed lint, test and build
- [x] `small` **README usage matches the code.** Every command, flag, and manifest field in the README was run against the real build and behaves as written. The README states the spec's Won't list plainly, so nobody files an issue asking for revoke buttons or signed reports. — done 2026-10-27 by ghost-grant-roadmap: every quick-start, live-check and report command, each flag and every manifest rejection rule run against `dist/`, all as written; Won't list now its own README section
- [x] `small` **Security.** `SECURITY.md` says how to report a vulnerability. A full-history secret scan (`gitleaks detect --log-opts="--all"` or equivalent) comes back clean, and the command and result are recorded in the PR that ticks this box. Test fixtures that look like tokens are obviously fake and documented as such. — done 2026-10-27 by ghost-grant-roadmap: `SECURITY.md` (private reporting, scope, fixtures documented as fake); `gitleaks detect --log-opts="--all"` (8.30.1) scanned 16 commits, no leaks found
- [x] **Live demo at `https://ai-automation-tools.dev/ghost-grant/`.** Served by GitHub Pages from this repo through an `actions/deploy-pages` workflow publishing the built `site/`. A visitor sees the mock decommission report with nothing to install. The org source bar sits across the very top, its note saying this is a demo with made-up credentials and its View source link pointing at `https://github.com/ai-automation-tools/nhi-toolkit`. Safe to publish: every agent name, account, key prefix and hash in the demo is fabricated. No real personal data, no local paths, and no network request other than the page loading its own files. The README hero's Live Demo badge and nav links resolve to the Pages URL above the fold. — 2026-10-31 by ghost-grant-roadmap: `pages.yml` deploy workflow, source bar, README badge and nav link added, Pages enabled (`build_type=workflow`, URL `ai-automation-tools.dev/ghost-grant/`); not ticked because nothing deploys until this merges into `main`. The next run ticks it once the URL answers `200` with the source bar. — done 2026-11-03: PR #12 deployed it; the old path 301s to `https://nhi-toolkit-demo.ai-automation-tools.dev/ghost-grant/`, which serves the report with the View source link.

## After public release

Nothing below blocks go-live.

### 🛡️ Charter and scheduling

- [x] **Docs site.** Move GhostGrant's user docs, as this tool's sidebar group, onto `https://nhi-toolkit.ai-automation-tools.dev/docs/` (`nhi-toolkit-site` repo `docs/`), per the org docs-site playbook (`org-docs/Docs/Playbooks/docs-site.md`) and the `docs-site` skill's "Move a repo's docs onto its site": convert the user guides, give the homepage a Docs link and card, delete the repo's copies and point every link at the pages, and add the *Docs site* section with its page map to `AGENTS.md`. If the suite has no docs section yet on `origin/main` of the site and no open PR adds one, create it (intro page for the suite, a group per tool); otherwise add this group. Done when `https://nhi-toolkit.ai-automation-tools.dev/docs/` answers 200 and lists every guide, `grep` finds no link to a deleted guide in either repo, and the PR body has its `Docs site:` line. — done 2026-12-08 by ghost-grant-roadmap, live check after merge: the site's new `docs/` (suite intro plus the GhostGrant group: `ghost-grant-manifest`, `-checks`, `-reports`, `-inventory`), a Docs link in the homepage nav, the GhostGrant section and Resources; `docs/manifest.md` and `docs/inventory.md` deleted, the README's usage sections now one Docs section, README, `docs/README.md` and `skills/ghost-grant/SKILL.md` repointed, *Docs site* in `AGENTS.md`; all 14 URLs answer 200 served locally
- [x] `small` **Responsible use.** A README section after "What it won't do": check only agents you retired and are authorised to test, `--live` sends each token once to its own provider and stores nothing, tokens never go in a manifest, a report isn't compliance evidence. Done when the section exists and the homepage resources link it. — 2026-11-17 by ghost-grant-roadmap: README › Responsible use added (PR `roadmap/auto-2026-11-17`); open until ghost-grant-site's Resources links `README.md#-responsible-use`, which this repo's runs can't edit. — done 2026-12-08 by ghost-grant-roadmap: the suite homepage (`nhi-toolkit-site`, which replaced ghost-grant-site) gets a *GhostGrant responsible use* card in Resources linking the README's `#-responsible-use`, in the paired site PR on this branch's name
- [x] **Exit code a scheduler can act on.** `ghostgrant check` exits 2 when the run writes a new ALERT (dead to alive), 0 otherwise, 1 on error; README › Re-checks and alerts documents it; tests cover a flip, a clean run and nothing due. Why: today `check` returns 0 even after `appendAlert` (`src/run.ts`), so cron or Cronsole can't notify on a flip. — done 2026-11-24 by ghost-grant-roadmap: `check` in `src/run.ts` counts the alerts each record writes and returns 2 if any; codes table in README › Re-checks and alerts and the help text; the flip and unknown-retry tests assert 0, 2, back to 0 and nothing-due 0
- [x] **Cronsole catalog.** `scripts/build-registry.mjs` modelled on `edge-spectrum/site/scripts/build-registry.mjs`: Registry v1, pack `ghost-grant`, template `ghost-grant-recheck` (daily `ghostgrant check --live`, token env vars piped on stdin as task secrets), deterministic LF bytes + sha256 index, `--check` in CI, the daily Registry drift workflow, README link to each template's gallery page; mirrored into ghost-grant-site `/registry/` (add `*.json text eol=lf` there) with a Schedule it section. Needs the exit-code item first. *(2026-11-22, Mike: ship a weekly `ghost-grant-report` template too, running `ghostgrant report <agent> --json`, beside the daily re-check.)* — 2026-12-01 by ghost-grant-roadmap: this repo's half landed (PR `roadmap/auto-2026-12-01`): `scripts/build-registry.ts` (`.ts` like scope-drift-trimmer's, so lint and `tsc` cover it) writes `registry/` with both templates, `--check` in CI and `tests/registry.test.ts`, `publish-registry.yml` (`environment: registry-publish`), `registry-drift.yml`, README › Schedule it with Cronsole; ghost-grant-site already pins `*.json text eol=lf`. Open until the publish runs on `main` (drift green) and ghost-grant-site's homepage gains a Schedule it section linking `https://cronsole.ai-automation-tools.dev/#/collection/ghost-grant`, which this repo's runs can't edit. — done 2026-12-08 by ghost-grant-roadmap (already true on checking): `publish-registry.yml` ran green on `main` (latest 2026-12-04) and the catalog is in `nhi-toolkit-site` `registry/`, `registry-drift.yml` is green daily (latest 2026-12-08), and the suite homepage that replaced ghost-grant-site has a Schedule it section (`#schedule`) whose GhostGrant pack button links `https://cronsole.ai-automation-tools.dev/#/collection/ghost-grant`
- [x] Add the `SITE_ORG_DEPLOY_KEY` secret so the catalog mirrors into ghost-grant-site. 🔒 Needs owner — done 2026-11-27: deploy key with write access on `ghost-grant-site`; its private half is `SITE_ORG_DEPLOY_KEY` in this repo's `registry-publish` environment, which only `main` can use, so the publish workflow must set `environment: registry-publish`
- [x] Decide whether the Cronsole catalog also ships a weekly `ghostgrant report <agent> --json` template, or only the daily re-check. — done 2026-11-22: both (Mike); the Cronsole catalog item above now includes the weekly template
- [!] **Pair live tokens by fingerprint.** `check --live` matches a stdin token to a manifest credential by its salted hash as well as its prefix, so a same-prefix token can't be sent for the wrong credential; tests cover two credentials sharing a prefix. — 2026-12-15 by ghost-grant-roadmap: blocked on `OPEN-QUESTIONS.md` › *How should check --live recompute a manifest credential's salted hash?* The manifest's `hash` is a salted SHA-256 the user computes their own way, so GhostGrant knows neither the salt nor the construction and can't match a token to it yet.
- [x] `small` **GitHub REST API version 2026-03-10.** Move the GitHub adapter's `X-GitHub-Api-Version` header from `2022-11-28` to `2026-03-10`, after reading the breaking-changes list and confirming none touches `GET /user` (200 alive, 401 dead). Why: GitHub supports `2022-11-28` until March 10, 2028, and a retired version answers 410 Gone, which the adapter would report as `unknown` forever (https://docs.github.com/en/rest/about-the-rest-api/api-versions, https://docs.github.com/en/rest/about-the-rest-api/breaking-changes). Where: `src/adapters.ts`, `tests/`, `docs/UPSTREAMS.md`. Done when: the header and its test say `2026-03-10`, a test pins that a 410 is `unknown`, and the UPSTREAMS GitHub row matches. Changes what the adapter sends, so the PR waits for review. Not urgent before 2028. — done 2026-12-08 by ghost-grant-roadmap: the 26 breaking changes in `2026-03-10` read, none touches `GET /user`; `src/adapters.ts` sends `2026-03-10`, `tests/github.test.ts` pins the header and that a 410 is `unknown`, the UPSTREAMS GitHub row matches
- [x] `small` **Actions and ESLint current.** checkout and setup-node v7, upload-pages-artifact v5, deploy-pages v5 (node24), ESLint 10; lint, test, build and the Pages deploy green; `docs/UPSTREAMS.md` pins updated. Touches `.github/workflows/`, so the PR waits for review. — 2026-11-17 by ghost-grant-roadmap: ESLint 10 and the four actions bumped, `docs/UPSTREAMS.md` and `AGENTS.md` updated, lint, test and build green locally (PR `roadmap/auto-2026-11-17`); tick after merge once CI and the Pages deploy on `main` are green. — done 2026-11-24: PR #30 merged as 22e5766; CI (run 45053881323) and Pages (run 45053881349) on `main` both green

### 🖥️ Demo

- [-] **Stamp the demo build** *(Homepage refresh, 2026-11-09)* — **What:** add a `<meta name="build" content="<sha>">` tag to the demo's page, set to the commit SHA at deploy time, as Incubate's boilerplate does. `Get-SurfaceDrift.py` finds no build stamp on https://nhi-toolkit-demo.ai-automation-tools.dev/ghost-grant/, so a stale deploy can't be told from a current one. **Done when:** `Get-SurfaceDrift.py` shows the ghost-grant demo `current` after a deploy. — 2026-12-15 by ghost-grant-roadmap: `site/index.html` carries `<meta name="build" content="__BUILD_SHA__">`, which the suite's `pages.yml` swaps for `GITHUB_SHA` (and greps for) when it assembles `_pages/ghost-grant/`; `tests/site.test.ts` pins the placeholder. Tick after merge once `Get-SurfaceDrift.py` shows the ghost-grant demo `current` after the deploy
- [ ] `small` **Demo shows Slack too.** Add a fictional Slack bot token to `site/demo-record.json` (still exactly one flip), regenerate `demo-report.json` and `demo-inventory.json`; the demo test passes.
- [ ] `small` **Demo in house style.** A Light/Dark switch (`ghost-grant.theme`, no flash) and a footer linking the homepage and ai-automation-tools.dev.

### 🧩 Fast-follow slices

- [x] Decide whether Slack's `token_expired` counts as dead (`docs/OPEN-QUESTIONS.md`, asked 2026-11-03); yes is a one-word change to `SLACK_DEAD` with one test. — done 2026-11-17 by ghost-grant-upstream: Mike answered yes on 2026-11-16; `token_expired` is in `SLACK_DEAD` with a test, and Slack's `auth.test` docs list it as "Authentication token has expired."

- [x] **Slice 2: Slack adapter.** Same shape as Slice 1, calling `auth.test`: `ok: true` is alive, `invalid_auth`/`token_revoked`/`account_inactive` are dead, anything else is unknown. Mocked tests for each, and the adapter interface from Slice 1 holds without changes (or the PR says what changed and why). — done 2026-11-03 by ghost-grant-roadmap: `slack` in `src/adapters.ts` POSTs `auth.test` with a bearer header; the `Adapter` type is unchanged, the timeout wrapper is now shared with `github`; 66 tests
- [x] **Agent Security Suite inventory format.** Read and write the suite's shared format, [agent inventory schema v0.1](https://ai-automation-tools.dev/schemas/agent-inventory/v0.1.json) (vendor it to `schemas/agent-inventory.schema.json`, never edit the copy). `ghost-grant import <inventory.json>` takes the identities with `status: "retired"` and their `credentials[]` (fingerprints only) as the check list; each re-check writes `lastVerifiedDeadAt` on a dead credential and a finding with `ruleId` `ghost-grant/credential-still-live` (severity `critical`) for a live one; `ghost-grant export --format inventory` writes a schema-valid document. Every read and write is validated against the schema, an invalid file exits non-zero naming the first error, another producer's `x` keys round-trip unchanged, and the demo can download its sample as an inventory. Why: other suite tools (an MCP config scanner, a granted-versus-used trimmer) emit this format, so a retired agent found by one can be proven dead by this one without re-keying. — done 2026-11-10 by ghost-grant-roadmap: `ghostgrant import` / `ghostgrant export --format inventory` (the bin is `ghostgrant`; `ghost-grant` is the producer name) in `src/inventory.ts`, validated by a small in-repo validator for the schema's keywords; `lastVerifiedDeadAt` and findings come from the record's checks at export; imported credentials pair live tokens by fingerprint; demo links `demo-inventory.json`; 83 tests
- [ ] **Slice 5: AWS IAM adapter.** Calls STS `GetCallerIdentity` for an access key ID, signing requests with SigV4 written here or with the smallest AWS SDK client that does it (the PR says which and why). `InvalidClientTokenId` is dead, a valid identity is alive, throttling and network errors are unknown. Mocked tests for each, and no secret access key ever appears in a log, record or report.
- [ ] **Slice 6: Okta adapter.** Same shape as Slices 1 and 2, mocked tests, no live tenant needed.
- [ ] **Slice 7: Google Workspace adapter.** Same shape, mocked tests. The build plan flags this one as the widest estimate.
- [ ] **Alert delivery (spec: Should).** A flip alert can also go to a webhook URL from config. Slack and email come after that, if anyone asks.
- [ ] **`--watch` mode and CSV export (spec: Could).** Only if real users ask for them.
- [ ] **Mark short-lived tokens.** A credential whose prefix shows a token that expires on its own (a GitHub App installation token, `ghs_`, one hour; a Slack rotating access token, `xoxe.xoxb-`, `xoxe.xoxp-` or `xoxe.xapp-`, 12 hours) is flagged short-lived: `decommission` prints a note that its dead answers will say nothing about the App private key or `xoxe-` refresh token that mints new ones, and `report` (text and `--json`, through the `Report` type) marks it with the same note, so a `clean` verdict can't quietly rest on tokens that were always going to expire. Done when tests cover a manifest with a `ghs_` and an `xoxe.xoxb-` credential (note printed, report marked) and a `ghp_` one (unchanged), and `npm run lint`, `npm test` and `npm run build` pass. (source: https://github.blog/changelog/2026-10-02-stateless-github-app-installation-tokens-rolled-out/, 2026-10-02; https://docs.slack.dev/authentication/using-token-rotation, 2026-11-27)

### 📚 Docs and agents

- [ ] **Re-check lifecycle diagram.** An Archify lifecycle diagram in `docs/diagrams/` (decommission → 24h/7d/30d/90d → clean / dead-so-far / flipped / unknown), code-pinned to `src/run.ts`, with a builder `--check`; embedded on the homepage in Live mode.
- [x] **Agent skill.** `skills/ghostgrant/SKILL.md`: decommission a retired agent's manifest, run check, read the report verdicts; installable with `npx skills add ai-automation-tools/ghost-grant`. — done 2026-11-28: PR #34 added `skills/ghost-grant/SKILL.md` (folder is `ghost-grant`, not `ghostgrant`; covers decommission, check, report, import, export and scheduling) and linked it from the README

### 📣 Publish and promote

- [ ] Hand the tool to one real security or platform engineer at a small company and write down whether they'd run it. This is the build plan's checkpoint for the memo's key assumption. 🔒 Needs owner
- [x] Publish the CLI to npm. 🔒 Needs owner — done 2026-12-10: `@nhi-toolkit/ghost-grant` 0.1.0 (the command is still `ghostgrant`), released with the rest of the suite; see the [suite changelog](../../../docs/CHANGELOG.md).
- [ ] Launch post with one real example report, sent to the two or three places platform engineers running AI agents read. 🔒 Needs owner
- [x] Custom subdomain `ghost-grant.ai-automation-tools.dev`. 🔒 Needs owner — done 2026-11-03: graduation put the homepage there (ghost-grant-site) and the demo on ghost-grant-demo.
- [ ] Twelve weeks after v0.1, check the falsifier: under 20 stars and 2 or fewer unprompted issues means stop adding providers and rethink. 🔒 Needs owner

### 💰 Revenue

- [ ] Decide whether the hosted attestation tier cut from the idea card is worth revisiting, using stars, npm downloads and issues as the evidence. Its own spec and ADR if yes. 🔒 Needs owner

---

<p align="center">
  <a href="README.md">← Docs home</a> ·
  <a href="CHANGELOG.md">Changelog →</a>
</p>
