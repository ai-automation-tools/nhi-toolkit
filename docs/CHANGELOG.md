<h1 align="center">📝 Changelog</h1>

<p align="center">
  <em>Suite-wide changes. Each tool's own changes are in <code>tools/&lt;tool&gt;/docs/CHANGELOG.md</code>.</em>
</p>

---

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
