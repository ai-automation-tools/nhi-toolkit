<h1 align="center">📋 Scope Drift Trimmer Changelog</h1>

<p align="center">
  <em>What changed in Scope Drift Trimmer, newest first.</em>
</p>

<p align="center">
  <a href="ROADMAP.md"><img src="https://img.shields.io/badge/plan-ROADMAP-8B5CF6?style=for-the-badge" alt="Roadmap"></a>
  <a href="README.md"><img src="https://img.shields.io/badge/↩-docs-6B7280?style=for-the-badge" alt="Docs home"></a>
</p>

---

Entries that close a roadmap item carry the roadmap phase in italics.

## Unreleased

- *Publish and promote* `CONTRIBUTING.md`: how to run the tests, add a rule with its two fixtures, and add an adapter with its fixtures and the contract test. The README's Development section links it.
- *Next slices* ESLint and `@eslint/js` move from 9 to 10, the major the rest of the suite uses. Development only: no source, lint-config or output change.
- *Next slices* The GitHub Actions were already on their current majors in the suite's workflows (checkout and setup-node v7, upload-pages-artifact and deploy-pages v5); `docs/UPSTREAMS.md` now says so.
- *Next slices* `sdt merge <inventory.json> <inventory.json...>` combines GhostGrant, MCPFrisk, `sdt` and other suite inventories by identity id and runs the rules on the result (`src/merge.ts`). The newest data wins where documents disagree; a grant is `usageKnown: true` only when no document says its use isn't recorded; windows end at the earliest data time among the documents that record grant use; every tool's findings, and a reviewer's `accepted-risk` or `false-positive`, are kept.
- *Next slices* `--csv <file>` on `analyze` and `merge` writes an access-review spreadsheet (`src/review.ts`): a row per grant, passing ones too, with its use graded `used`, `not used` or `not judged` and why, its findings and evidence, and blank decision columns. Cells a spreadsheet would run as a formula are defused.
- GitHub import: `sdt analyze` reads GitHub App installations (`GET /orgs/{org}/installations`, saved by the new export command on the docs site) through core's GitHub mapper. One `oauth-app` per installation, a grant per permission, every one `usageKnown: false` because GitHub records no per-permission use, so nothing is called unused; `administration` with write raises `narrower-permission-available`, and the GitHub draft names the permission without its `:<level>` suffix. Token, SSO-credential and deploy-key pages are refused by name (the hub reads those). An imported identity whose mapper writes no notes keeps its source files in `x["scope-drift-trimmer"].sources`, so evidence names them on a re-run too. API-request audit events wait on core. *Next slices*
- `@nhi-toolkit/scope-drift-trimmer` 0.1.1: the npm page's README now installs from npm (0.1.0 shipped the pre-release README). No code change.
- *Publish and promote* On npm as `@nhi-toolkit/scope-drift-trimmer` 0.1.0 (`npm install --global @nhi-toolkit/scope-drift-trimmer`; the command is still `sdt`). The workspace package takes that name.
- The AWS importer also reads the role inventory, `aws iam get-account-authorization-details` and `aws iam get-role` output: one grant per policy, graded from its Allow statements, with the role's `RoleLastUsed` as its last use. Those grants have no per-permission use record, so no unused-permission finding comes from them.
- The Okta importer reads API-token metadata (`GET /api/v1/api-tokens` pages) as identities; this tool's v0.1 import writes their v0.2 kind `api-key`, and any other kind v0.1 lacks, as `other`.
- `package.json` exports `scope-drift-trimmer/engine` (`src/engine.ts`), so the hub's `nhi mcp` can run the analyzer in-process.
- `sdt analyze` reads an `nhi export`: the mappers' notes under `x["nhi-hub"]` and the earliest `syncs[].dataTime` as the data's time, so its findings match analyzing the same exports directly (a test pins it). `exported-at.json` handling moved to core.
- `sdt analyze` also reads the inventory schema v0.2 draft (`packages/core`) and writes its output in the input's version, v0.2 fields unchanged. Any other `schemaVersion` still exits 2. Export imports still write v0.1.
- The AWS, Entra and Okta importers moved to the suite's `packages/core/src/sources/` as `awsMapper`, `entraMapper` and `oktaMapper` behind core's `Mapper` interface (the old `Adapter`; `extensions` is now `notes`, returning `SourceNotes`), so the hub can use the same mappings. `AwsRecommendation` and `OKTA_WRITE_EVENTS` come from core; `DEFAULT_WINDOW_DAYS` is `AWS_WINDOW_DAYS`. Output is unchanged.
- The inventory schema, its types, its validator, `readJson`, `isoTime` and `clean` moved to the suite's `packages/core` (`@nhi-toolkit/core`); `schemas/` is gone. The validator's enum and minimum messages now read `must be one of: …` and `must be at least …`. The demo loads core through an import map, and `npm run build` compiles it to `_site/core/`. Behaviour is otherwise unchanged; the keyword-coverage test moved with the validator.
- A second Cronsole template, `scope-drift-trimmer-export-review`: the built `sdt analyze` on a folder of AWS IAM, Entra ID or Okta exports, weekly, to an output file outside the folder, failing at `high` by default. Windows end when the export was taken, so a week nobody refreshes the folder gives the same answer; an Entra ID or Okta export needs the `exported-at.json` its script writes. It joins the `scope-drift-trimmer` pack and the README links it. The homepage's Schedule it section, found already live on the suite site, closes the Cronsole catalog item. *Next slices*
- How to use Scope Drift Trimmer moved to the suite's docs site, https://nhi-toolkit.ai-automation-tools.dev/docs/: three pages in its Scope Drift Trimmer group (Run an analysis, Export your data, Rule catalog). `docs/rules.md` is gone, the README's Usage, export, rules and Cronsole sections became one Docs section, every link points at the pages (including `sdt --help`, the no-role-ARN error and the summary note when an export has no data time), `sdt --help` now lists Okta exports too, and `AGENTS.md` has a *Docs site* section with the page map. *Next slices*
- The Cronsole catalog is published at `nhi-toolkit.ai-automation-tools.dev/registry/`, merged with GhostGrant's. The inventory-review template's description and `repoPath` help now name the `tools/scope-drift-trimmer` folder of an `nhi-toolkit` clone; its command is unchanged.
- Moved into the NHI Toolkit suite repo (`ai-automation-tools/nhi-toolkit`, `tools/scope-drift-trimmer/`) with its history; the old repo is archived.
- An empty Entra page counts as Graph only when its `@odata.context` host is exactly `graph.microsoft.com`, not when the string merely contains it (CodeQL, on the first scan in the suite repo).
- `CLAUDE.md` is gone: Claude Code reads `AGENTS.md` directly.

**Fixed**
- Windows end at the data's time, not the run's. An import ends every window at the earliest time its files record for when the data was taken (an AWS finding's `analyzedAt`, a last-accessed report's `JobCompletionDate`, or the new `exported-at.json` that the README's Entra ID and Okta scripts write), never later than the run, and falls back to the run's time with a note in the summary only when none records one. The output's `generatedAt` stays the write time; the data's time is kept in `x["scope-drift-trimmer"].dataTime`, so re-running on an old export or on `sdt`'s own output a month later gives the same findings (tested at 30 and 120 days for AWS, Entra and Okta). An Okta event after the window's end now counts as use instead of being dropped. The Cronsole template (0.1.1) no longer warns that its output can't be re-analyzed. *Next slices*

**Added**
- A Cronsole template catalog: `scope-drift-trimmer-inventory-review` runs the built `sdt analyze` daily on an inventory another suite tool writes, to a separate output file, and fails at the chosen severity (`critical` by default). It is linked from the README's "Schedule it with Cronsole" section with its pack. `node scripts/build-registry.ts` writes it to `registry/` as Registry v1 with a sha256 index; `npm test` and a CI step fail when it is stale or a template runs anything but `analyze` with documented flags. `publish-registry.yml` mirrors it to the homepage repo from `main` and `registry-drift.yml` checks the hosted copy daily; neither can publish until the owner adds the deploy key. No export-folder template yet: export windows end at the run's time, queued as its own roadmap item. *Next slices*
- Upstream worklist: `docs/UPSTREAMS.md` lists the export formats, platform APIs and CDN/hosting assumptions the code depends on, for the biweekly upstream check; `.github/dependabot.yml` turns on weekly grouped npm and GitHub Actions updates (majors ignored).
- Okta import: `sdt analyze` reads service apps from Okta's Client API, their scope grants and 90 days of System Log (`src/okta.ts`, export snippet in the README). A scope no access token carried in the window is `usageKnown: true` and can be unused; an app with no event in the window can be dormant; token events that don't record their scopes, or no System Log at all, leave every grant `usageKnown: false`. A `.manage` scope that tokens carried with no write event it covers raises `narrower-permission-available`, never `unused-grant`, with evidence marking the event-to-scope mapping as inference; its draft grants the `.read` scope back, and the plain Okta revoke draft no longer suggests one. The client secret is dropped. *Next slices*
- `.github/workflows/pages.yml`: on every push to `main` it runs `npm run build`, stamps the page's `<meta name="build">` with the commit, and publishes `_site/` to GitHub Pages at `https://ai-automation-tools.dev/scope-drift-trimmer/`. Pages is enabled for the repo with `build_type=workflow`. *Public release* (part of the live-demo item)
- CI runs `sdt analyze` on the demo's planted estate and `scripts/check-inventory.ts` on the output: it fails when the vendored schema differs from the published `https://ai-automation-tools.dev/schemas/agent-inventory/v0.1.json`, the output doesn't validate, or `legacy-invoice-sync` isn't flagged `critical`. *Public release*
- Build stamp: `site/index.html` carries `<meta name="build" content="__BUILD_SHA__">` for the Pages workflow to fill in. *Public release*
- AWS and Entra ID import: `sdt analyze` takes export files and folders as well as an inventory. `src/aws.ts` reads IAM Access Analyzer unused-access findings, the analyzer (its `unusedAccessAge` is every grant's window), its recommended policies (used as the draft) and action-level last-accessed reports; `iam:PassRole` and data-plane actions are `usageKnown: false`, and only roles are imported. `src/entra.ts` reads service principals with owners, `appRoleAssignments`, `oauth2PermissionGrants` and the beta sign-in activity report; an app that signed in inside the 90-day window, or has no sign-in record, gets its grants marked `usageKnown: false` with the reason in evidence. Both pass the adapter contract test on fictional fixtures and copy only key ids and dates from credentials. `dormant-privileged-identity` now needs the identity's own last use on record and is `critical` only when the source records no owner. The demo loads several export files at once. Export commands and the Entra ID P1/P2 requirement are in the README; the rule catalog is `docs/rules.md`. *Slice 3: AWS and Entra import*
- Demo page in `site/`, built to `_site/` by `npm run build`: it imports the engine and rules from `src/` (no copy), runs them on a fictional 16-grant estate, and names `legacy-invoice-sync` and its `critical` finding on load. Findings sort by severity with the severity written out, each with its evidence and a copy-draft button; every identity lists every grant with its `usageKnown` label and verdict; a visitor's own inventory is analyzed in the browser; "Download inventory" saves a schema-valid v0.1 document. House style with a Light | Dark switch, checked at 390px. `tests/demo.test.ts` runs the page's analysis with `fetch` and `XMLHttpRequest` stubbed to fail. *Slice 2: Demo with the planted problem*
- `sdt analyze <inventory.json> [--out <file>] [--fail-on <severity>]`: reads an agent inventory, validates it against the vendored schema v0.1 (`schemas/agent-inventory.schema.json`), runs `dormant-privileged-identity`, `unused-grant`, `narrower-permission-available` and `usage-not-observable`, and writes the document back with its findings and Entra, AWS, GitHub and Okta draft remediations. Invalid input exits 2 with the schema path of the first error and writes nothing; other producers' identities, findings and `x` data pass through unchanged. The `Adapter` interface ships with the inventory-passthrough adapter and its contract test, and a test runs the CLI with outbound sockets blocked. *Slice 1: Engine and rules*

**Docs**
- Roadmap refresh: a new Next slices item, **Entra Agent ID identities in the Entra import**: agent identities come in as `ai-agent`, with their sponsor as the accountable owner. Why now: Entra Agent ID is generally available and `agentIdentity` is in Graph v1.0 (docs of 2026-10-23 and 2026-11-02), and the importer labels these agents `oauth-app` and ignores their sponsors.
- README: status badge now active (was incubating), and the Live Demo badge links to `https://nhi-toolkit-demo.ai-automation-tools.dev/scope-drift-trimmer/`.
- ROADMAP: ticked the deploy key item: deploy key with write access on `scope-drift-trimmer-site`; its private half is `SITE_ORG_DEPLOY_KEY` in this repo's `registry-publish` environment, which only `main` can use, so the publish workflow must set `environment: registry-publish`.
- Upstream check, 2026-11-25: every `docs/UPSTREAMS.md` row read against its source, no code drift found. The consent-script row now says the demo page doesn't load `consent.js`; the Toolchain table has the registry's latest majors; the GitHub Actions and ESLint 10 bumps are queued on the roadmap. *Next slices*
- The demo is live at `https://ai-automation-tools.dev/scope-drift-trimmer/` (build stamp `b5e2972`); the README hero has a Live Demo badge and the early-warning note no longer says the page is still to go live. *Public release*
- README usage checked against the packed build: install from an `npm pack` tarball, `-v` and `-h` in the flag table, both sample runs re-run as installed, and the Won't list now says no secret is held or printed. `*.tgz` is gitignored. *Public release*
- Responsible use section in the README (defensive only, your own or authorized systems, drafts only, fictional demo data), linked from `SECURITY.md`. *Public release*
- Roadmap rechecked against the org's 2026-11 requirements: the intro names the roadmap routine instead of its days; new release items for the Pillar A schema-in-CI gate and the build stamp; the live-demo item stamps the build.
- Roadmap format fix: `## 🧩 Next slices` under `## After public release` is now a `###` group, as the standard requires. No item changed.
- Prior-art check in `docs/reports/2026-11-prior-art-check.md`: thirteen open-source tools, Prowler the closest, none joining Entra and AWS grants to usage per identity with drafted trims. The build plan's first stop rule doesn't fire. *Slice 0: Gate check*

## 2026-11-05

**Added**
- Repo scaffold: a TypeScript CLI (`sdt`) that prints its version, with `npm run build`, `npm test` and `npm run lint` all passing, an MIT licence, and an `.env.example` that says there are no settings.
- CI on push to `main` and on every PR, on Ubuntu and Windows: lint, test and build. *Public release*
- `SECURITY.md` with private reporting through GitHub and what counts as a vulnerability here, including a false "unused" claim. *Public release*
- Demo shell in `site/`: the org source bar, a "coming soon" body, and the app icon (scissors on the shared dark tile, in tan) as its favicon. *Public release*

**Docs**
- Root README, the docs hub, this changelog, and a roadmap that puts Slices 0 to 3 of the build plan above the release line.
- The spec and build plan copied from the private business plan into `docs/product/`, and ADR-001 into `docs/decisions/`. The repo name question in the spec is settled as `scope-drift-trimmer`.
- A full-history secret scan came back clean. *Public release*

---

<p align="center">
  <a href="README.md">← Docs home</a> ·
  <a href="ROADMAP.md">Roadmap →</a>
</p>
