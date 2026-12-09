<h1 align="center">🗺️ Roadmap</h1>

<p align="center">
  <em>From two single-tool repos to one NHI suite that new tools join as folders.</em>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/now-after_public_release-F59E0B?style=for-the-badge" alt="Now: after public release">
  <img src="https://img.shields.io/badge/stage-public_since_2026--11--03-2ea44f?style=for-the-badge" alt="Stage: public since 2026-11-03">
  <a href="../README.md"><img src="https://img.shields.io/badge/↩-README-6B7280?style=for-the-badge" alt="Back to README"></a>
</p>

---

Worked by hand: suite-wide work only. Each tool's roadmap is `tools/<tool>/docs/ROADMAP.md`, worked by
that tool's roadmap routine. **Every item above `## After public release` is a go-live gate** for the
suite. Ticking an item adds its line to the [changelog](CHANGELOG.md) and updates any doc it made
stale, in the same commit.

## 🧱 Phase 1: One repo (done 2026-12-04)

- [x] GhostGrant in `tools/ghost-grant/`, Scope Drift Trimmer imported with its history into `tools/scope-drift-trimmer/` — done 2026-12-04: `git subtree add`
- [x] npm workspaces, one lockfile; `npm run lint`, `npm test`, `npm run build` at the root run both tools — done 2026-12-04
- [x] One CI (Ubuntu and Windows) with each tool's extra checks; one Pages site serving `/ghost-grant/`, `/scope-drift-trimmer/` and an index — done 2026-12-04
- [x] Repo, demo and clone URLs in both tools point at `nhi-toolkit` — done 2026-12-04

## 🏷️ Phase 2: Rename and hosts (done 2026-12-07)

- [x] Repo renamed `ghost-grant` → `nhi-toolkit` — done 2026-12-04: GitHub redirects the old URLs
- [x] Pages custom domain is `nhi-toolkit-demo.ai-automation-tools.dev`, HTTPS enforced; `/`, `/ghost-grant/` and `/scope-drift-trimmer/` answer 200 — done 2026-12-04. `ghost-grant-demo.` no longer resolves to anything; `scope-drift-trimmer-demo.` still serves the archived repo's last build
- [x] Both tool homepages (`ghost-grant-site`, `scope-drift-trimmer-site`) link the suite repo, the new demo paths and the suite clone steps — done 2026-12-04: ghost-grant-site #5, scope-drift-trimmer-site #4
- [x] `scope-drift-trimmer` archived with a README pointing here — done 2026-12-04: scope-drift-trimmer #25. `scope-drift-trimmer-site` stays: it serves the homepage and the Cronsole catalog
- [x] Local clone folder renamed `Live_Apps/ghost-grant` → `Live_Apps/nhi-toolkit` and the archived clone moved to `Repos/Archive/scope-drift-trimmer`; then the four jobs' `repo`, the `fleet.json` path and REPOS.md (`Update-RepoInventory.ps1`) follow. Done 2026-12-06: the clone is `Mike_IAM/Repos/nhi-toolkit` (restructure phase 2), the archived clone is in `Repos/Archive/scope-drift-trimmer`, and the jobs, `fleet.json` and REPOS.md follow.
- [x] One suite homepage at `nhi-toolkit.ai-automation-tools.dev` covering both tools, with one Cronsole catalog at `/registry/` holding both packs; the two tool homepages forward to it, `registry-drift.yml` checks only the new host, and Cronsole's gallery `EXTERNAL_SOURCES` lists it in place of the two old hosts — done 2026-12-04: `ghost-grant-site` renamed `nhi-toolkit-site` (nhi-toolkit-site #6); `publish-registry.yml` merges every `tools/<tool>/registry/`; each tool's `--published` compares only its own entries; Scope Drift Trimmer's template now points at `tools/scope-drift-trimmer` of a suite clone
- [x] `scope-drift-trimmer-demo.` forwards to `nhi-toolkit-demo./scope-drift-trimmer/` — done 2026-12-07: the archived repo's Pages now serve an index and `404.html` redirect from a `gh-pages` branch (query and hash kept); repo re-archived

## 🔗 Phase 3: Everything that named the old repos (done 2026-12-04)

- [x] Routines: `fleet.json`, the two roadmap and two upstream jobs (suite repo, per-tool branches `roadmap/auto-<tool>-` and `upstream/auto-<tool>-`, prompts read `tools/<tool>/`), `org-pr-sweep` target, `surfaces.json`, `Get-RoadmapStatus.ps1` — done 2026-12-04: claude-routines bda384b
- [x] Landing page: both cards' demo, source and quick-start links; the Pillar A line names every security tool; `docs/LINKS.md` — done 2026-12-04: landing page #111. Replaced the same day by one suite card linking the suite homepage and demo index
- [x] Apex cards, GitHub list and `docs/LINKS.md`; `Shared-Hosting/favicons.md` and `Icons/nhi-toolkit.svg` — done 2026-12-04
- [x] org-docs: Agent Security Suite members table, app-homepage playbook rows, release-checklist hosts, org README repo row — done 2026-12-04 (committed by the daily Org Docs Commit job)
- [x] `agent-skills` fetches the ghost-grant skill from `tools/ghost-grant/skills/` — done 2026-12-04: agent-skills #155

## 🚦 Public release

- [x] Public: the repo kept GhostGrant's public status (2026-11-03); Scope Drift Trimmer's code was public since 2026-11-24 — done 2026-12-04

## After public release

Nothing below blocks go-live.

### Growth

The suite's routines work each tool's own roadmap (`tools/<tool>/docs/ROADMAP.md`); the runway checks count those too.

- [ ] The next NHI tool lands as `tools/<name>/`, not a new repo; the org pipeline's graduate stage knows to put Pillar A identity tools here
- [ ] One `nhi` command with a subcommand per tool, once a third tool makes two bin names a nuisance
