<h1 align="center">📝 Changelog</h1>

<p align="center">
  <em>Suite-wide changes. Each tool's own changes are in <code>tools/&lt;tool&gt;/docs/CHANGELOG.md</code>.</em>
</p>

---

## 2026-12-10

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
