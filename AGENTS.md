# AGENTS.md

Standing orders for any agent working in this repo: a person's session, a tool's roadmap
routine, or the org PR sweep.

## What this repo is

The NHI Toolkit: one inventory of every non-human identity, with analyzers on top
([ADR-002](docs/decisions/adr-002-live-inventory-hub.md)). The analyzers live one folder each under
`tools/`; shared code lives under `packages/`. It was `ghost-grant` until 2026-12; Scope Drift
Trimmer was folded in with its history.

| Part | Folder | Its own orders |
|:---|:---|:---|
| Core: the schema, validator, types, source mappers, hygiene helpers | `packages/core/` | This file |
| Hub: CLI `nhi`, snapshots, the current view | `packages/hub/` | This file; [`README.md`](packages/hub/README.md) |
| Scope Drift Trimmer | `tools/scope-drift-trimmer/` | [`AGENTS.md`](tools/scope-drift-trimmer/AGENTS.md) |
| GhostGrant | `tools/ghost-grant/` | [`AGENTS.md`](tools/ghost-grant/AGENTS.md) |
| Unvaulted Privileged, Orphan Owner, Credential Age, Prefer Federated, Third-Party App, Human Use, Reuse, Drift | `tools/unvaulted-privileged/`, `tools/orphan-owner/`, `tools/credential-age/`, `tools/prefer-federated/`, `tools/third-party-app/`, `tools/human-use/`, `tools/reuse/`, `tools/drift/` | This file; each tool's `README.md`. Small analyzers over the hub's linked view: an engine, a CLI, tests. Their roadmap items live in the suite roadmap |

## Rules

- **Work inside one tool at a time**, and follow that tool's `AGENTS.md`. Its "repo root" means its
  folder, except for the commands below. Its `docs/ROADMAP.md` and `docs/CHANGELOG.md` are that
  tool's; the root [`docs/ROADMAP.md`](docs/ROADMAP.md) is the hub's: `packages/`, `site/`, root
  workflows and `docs/`. A tool's roadmap run never edits `packages/`; a change core needs is an
  item on the root roadmap.
- **One schema, in `packages/core`.** Read the inventory schema, its types and its validator from
  `@nhi-toolkit/core`; never vendor a copy. Core stays browser-safe (no Node built-ins in `src/`),
  because the demos load it as-is.
- **Read-only, always.** Analyzers stay offline: they read inventory JSON and draft. Only
  `packages/hub` may pull inventory over the network, by ADR-002's connector rules:
  GET only plus listed read POSTs, credentials by reference, never a secret value. GhostGrant's
  liveness probes are the one other network use. `nhi mcp` (`packages/hub/src/mcp.ts`) reads
  snapshots only: it never imports a connector or the sync code, and a test holds it to that.
- **Install and verify from the root.** `npm install`, `npm run lint`, `npm test` and
  `npm run build` run every workspace (npm workspaces, one root `package-lock.json`). All three pass
  before a PR opens. To run one tool: `npm test -w tools/<tool>`.
- **Releases go to npm as `@nhi-toolkit/*`** (one package per workspace, each versioned on its own;
  a dependency range like `^0.1.0` takes patch releases). Bump the versions that changed, then `npm run build`, `npm run build:npm` (stages the hub and analyzers as compiled JS in
  `npm-dist/`) and `npm stage publish npm-dist/<name>` for each; core publishes from
  `packages/core/dist` (`npm run build -w packages/core`). The owner approves the staged versions on
  npmjs.com with 2FA; never publish without that ask. Rebuild `npm-dist/` after any README edit,
  since npm shows the README the package was built with.
- **No code shared between tools** except through `packages/`. When a second tool needs the same
  thing, it moves to `packages/core` (or a new package), not a copy.
- **Workflows live only at the root** (`.github/workflows/`). A tool's step names start with the
  tool's folder name.
- **A new analyzer is a folder here, not a new repo.** The root README's *Adding a tool* says what it needs.
- **Never push to `main`.** Branch, open a PR, let CI pass.
