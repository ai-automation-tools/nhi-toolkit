# AGENTS.md

Orders for any agent working in this repo: a person's session, a tool's roadmap routine, or the org
PR sweep. This repo is public.

## What this repo is

The NHI Toolkit: one inventory of every non-human identity, with analyzers on top
([ADR-002](docs/decisions/adr-002-live-inventory-hub.md)). The analyzers live one folder each under
`tools/`; shared code lives under `packages/`.

| Part | Folder | Its own orders |
|:---|:---|:---|
| Core: the schema, validator, types, source mappers, hygiene helpers | `packages/core/` | This file |
| Hub: CLI `nhi`, snapshots, the current view | `packages/hub/` | This file; [`README.md`](packages/hub/README.md) |
| Scope Drift Trimmer | `tools/scope-drift-trimmer/` | [`AGENTS.md`](tools/scope-drift-trimmer/AGENTS.md) |
| GhostGrant | `tools/ghost-grant/` | [`AGENTS.md`](tools/ghost-grant/AGENTS.md) |
| Unvaulted Privileged, Orphan Owner, Credential Age, Prefer Federated, Third-Party App, Human Use, Reuse, Env Isolation, Federation Trust, Drift | `tools/unvaulted-privileged/`, `tools/orphan-owner/`, `tools/credential-age/`, `tools/prefer-federated/`, `tools/third-party-app/`, `tools/human-use/`, `tools/reuse/`, `tools/env-isolation/`, `tools/federation-trust/`, `tools/drift/` | This file; each tool's `README.md`. Small analyzers over the hub's linked view: an engine, a CLI, tests. Their roadmap items live in the suite roadmap |

## Rules

- **Work inside one tool at a time**, and follow that tool's `AGENTS.md`. Its `docs/ROADMAP.md` and
  `docs/CHANGELOG.md` are that tool's; the root [`docs/ROADMAP.md`](docs/ROADMAP.md) is the hub's:
  `packages/`, `site/`, root workflows and `docs/`. A tool's roadmap run never edits `packages/`; a
  change core needs is an item on the root roadmap.
- **One schema, in `packages/core`.** Read the inventory schema, its types and its validator from
  `@nhi-toolkit/core`; never vendor a copy. Core stays browser-safe (no Node built-ins in `src/`),
  because the demos load it as-is.
- **Read-only, always.** Analyzers stay offline: they read inventory JSON and draft. Only
  `packages/hub` may pull inventory over the network, by ADR-002's connector rules:
  GET only plus listed read POSTs, credentials by reference, never a secret value. GhostGrant's
  liveness probes are the one other network use. `nhi mcp` (`packages/hub/src/mcp.ts`) reads
  snapshots only: it never imports a connector or the sync code, and a test holds it to that.
- **Install and verify from the suite root**, never from a tool folder. `npm install`, `npm run lint`,
  `npm test` and `npm run build` run every workspace (npm workspaces, one root `package-lock.json`).
  All three pass before a PR opens. To run one tool: `npm test -w tools/<tool>`.
- **Releases go to npm as `@nhi-toolkit/*`.** The owner approves staged versions on npmjs.com with
  2FA; never publish without asking. Steps: [`docs/releasing.md`](docs/releasing.md).
- **No code shared between tools** except through `packages/`. When a second tool needs the same
  thing, it moves to `packages/core` (or a new package), not a copy.
- **Workflows live only at the root** (`.github/workflows/`). A tool's step names start with the
  tool's folder name.
- **A new analyzer is a folder here, not a new repo.** The root README's *Adding a tool* says what it needs.
- **Never push to `main`.** Branch, open a PR, let CI pass.

## Shared by every tool

**Stack.** Versions live in each `package.json`; these are the choices that differ from the default:

- ESM (`"type": "module"`), Node 22.18 or newer. **npm**, not pnpm or yarn.
- Sources import each other with `.ts` extensions (`import { run } from "./run.ts"`). Node strips
  types at runtime and `tsc` rewrites the extensions on build (`rewriteRelativeImportExtensions`).
  `erasableSyntaxOnly` is on: no enums, no namespaces, no parameter properties.
- Tests: `node:test` and `node:assert/strict`, files in `tests/*.test.ts`. No Jest, no Vitest.
- Lint: ESLint flat config with `typescript-eslint` recommended, plus `tsc --noEmit`.
- CI runs on `ubuntu-latest` and `windows-latest`. Path handling has to work on both.
- `src/cli.ts` is the bin entry and stays thin. Logic goes in modules that take their inputs as
  arguments (file contents, the clock, the fetch function) so tests run without a process, a network
  or real time. Code the browser demos import never imports a `node:` built-in.
- Settings live in `.env` at the repo root, names in `.env.example`; the real environment wins. If a
  setting is ever needed, load it with Node's `util.parseEnv`. Never tell anyone to set a Windows user environment variable.

**Standards.**

- No new runtime dependency without a line in the PR body saying why.
- Never commit `.env*`, tokens, real exports, real tenant or account ids, real personal data, or local
  paths like `C:\Users\...` or `D:\...`. Token-shaped test fixtures are obviously fake (for example
  `ghp_FAKE...`) and must not match a real provider's checksum format.
- A workspace's `registry/` (the Cronsole template catalog) is written by its
  `scripts/build-registry.ts`, never by hand: edit the templates in the script and bump a template's
  `version` when its command changes. Tests and CI fail when `registry/` is stale.
- Commit messages: plain imperative sentences ("Add the GitHub adapter"), no Conventional Commit prefixes.

**What "done" means for a roadmap item.**

1. The item's own text is true of the code, checked by running it.
2. `npm run lint`, `npm test` and `npm run build` pass, and new behaviour has a test.
3. Anything the change made untrue is fixed: `README.md`, `docs/`, the `AGENTS.md` files, and the
   docs site pages.
4. The right `docs/CHANGELOG.md` has a line for it, tagged with the roadmap phase in italics, in the
   same commit that flips the box to `- [x]` with a dated note.
5. It's on a `roadmap/auto-…` branch with a PR into `main`.

**Docs site.** How to use each tool lives on https://nhi-toolkit.ai-automation-tools.dev/docs/, one
sidebar group per tool. The pages are hand-edited HTML in the `docs/` folder of
`ai-automation-tools/nhi-toolkit-site` (private; its `AGENTS.md` has the page rules). Setup (clone,
install, build, the quick start) stays in `README.md`; the roadmap, changelog, spec and other project
documents stay in `docs/`. Each tool's `AGENTS.md` says which changes need a page update and maps its
pages. **How:** edit the pages on a branch of `nhi-toolkit-site` named exactly as this PR's branch,
link the two PRs both ways, and merge the site PR first (the org PR sweep pairs them by name). Every
PR body has a `Docs site:` line: the site PR's link, or `no change` and why. Links meant for a user
(README, `--help`, error messages, `skills/`) point at the pages, never at a Markdown guide.
