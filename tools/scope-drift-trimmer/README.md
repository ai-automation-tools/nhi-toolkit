<a id="readme-top"></a>

<h1 align="center">✂️ Scope Drift Trimmer</h1>

<p align="center">
  <em>Lists what each service account, bot and agent was granted next to what it used,<br>says how good that usage evidence is, and drafts the trim for you to run.</em>
</p>

<p align="center">
  <a href="https://nhi-toolkit.ai-automation-tools.dev/docs/"><strong>Explore the docs »</strong></a>
</p>

<p align="center">
  <a href="docs/ROADMAP.md">Roadmap</a>
  ·
  <a href="https://github.com/ai-automation-tools/nhi-toolkit/issues">Report Bug</a>
  ·
  <a href="https://github.com/ai-automation-tools/nhi-toolkit/issues">Request Feature</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/status-active-2ea44f?style=for-the-badge" alt="Status: active">
  <a href="docs/ROADMAP.md"><img src="https://img.shields.io/badge/plan-ROADMAP-8B5CF6?style=for-the-badge" alt="Roadmap"></a>
  <a href="https://nhi-toolkit-demo.ai-automation-tools.dev/scope-drift-trimmer/"><img src="https://img.shields.io/badge/demo-live-2ea44f?style=for-the-badge" alt="Live Demo"></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-2ea44f?style=for-the-badge" alt="License: MIT"></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-6.0-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/Node.js-22.18+-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 22.18+">
  <img src="https://img.shields.io/badge/platforms-Entra_ID_·_AWS_IAM_·_GitHub_·_Okta-0078D4?style=flat-square" alt="Platforms: Entra ID, AWS IAM, GitHub and Okta">
  <img src="https://img.shields.io/badge/changes_applied-zero-6B7280?style=flat-square" alt="Changes applied: zero">
</p>

---

> [!WARNING]
> **Early.** `sdt analyze` reads an agent inventory document or AWS, Entra ID, GitHub and Okta export files
> and runs all four rules with draft fixes, and the demo page in `site/` runs the same engine
> in a browser, [live here](https://ai-automation-tools.dev/scope-drift-trimmer/). It's on npm as
> `@nhi-toolkit/scope-drift-trimmer`; the [roadmap](docs/ROADMAP.md) says what's next.

## 🎯 What it's for

Service principals, IAM roles and bot accounts pick up permissions and rarely give them back.
The platforms do record some usage, but unevenly. AWS knows which management actions a role
called; Entra ID only knows whether an app signed in at all; Okta logs the scopes in each token
and an app's writes, but none of its reads; GitHub knows almost nothing per
permission. A list of "unused permissions" that ignores that difference will tell you to remove
something that is in use.

Scope Drift Trimmer works in four steps:

| Step | What it does |
|:---|:---|
| **Import** | Reads files you export yourself: AWS Access Analyzer unused-access findings and last-accessed details, an Entra ID Graph export, GitHub App installations, Okta service apps with their scope grants and System Log, or an agent inventory document from another Agent Security Suite tool. |
| **Grade** | Marks every grant `usageKnown: true` only when the platform records its use, and says which data and which window back each claim. |
| **Flag** | Dormant privileged identities (worst when nobody owns them), unused write grants, permissions with a narrower alternative, and grants whose use can't be observed at all. |
| **Draft** | A platform-shaped change per finding: a Graph `DELETE`, an AWS policy diff, a GitHub permission downgrade, an Okta scope revoke. Each starts with `DRAFT.` and goes nowhere until you run it. |

The demo loads a fictional estate (8 identities, 16 grants) and flags `legacy-invoice-sync`, an
app with no owner that holds `Mail.ReadWrite` and `Mail.Send` and hasn't signed in for months,
before you click anything. It lists every grant with its `usageKnown` label, copies drafts,
analyzes an inventory or a set of export files you load (in the browser, never uploaded) and downloads the result as a
schema-valid inventory. To run it locally, `npm run build` and serve `_site/` with any static
file server; it uses JavaScript modules, so opening the file directly won't work.

### What it won't do

- Apply a change. It drafts; you review and run.
- Call a platform API or hold a credential. It reads exported files, and makes no network call.
- Hold or print a secret. Credentials keep their key id and dates; secret values are dropped.
- Narrow an AWS wildcard from last-accessed data alone. That data leaves out data-plane
  actions, so the narrowed role would break.
- Cover human identities or GCP, or run as a hosted service with accounts or telemetry.

### Responsible use

Scope Drift Trimmer is a defensive tool. Run it only on systems and exports you own or are
authorized to review. It makes no live API calls and never revokes anything itself: every
remediation is a draft that a human reviews and runs. The demo page uses planted, fictional
fixtures only; a file you load into it is analyzed in your browser and never uploaded.

## 🚀 Quick start

Install `sdt` from npm, with Node 22.18 or newer, and try it on the fictional fixture in a clone:

```bash
npm install --global @nhi-toolkit/scope-drift-trimmer
git clone https://github.com/ai-automation-tools/nhi-toolkit.git
cd nhi-toolkit/tools/scope-drift-trimmer
sdt analyze tests/fixtures/estate.inventory.json --out inventory.json
```

To build it yourself instead: `npm install` at the clone's root, then `npm run build` here and
`node dist/src/cli.js`.

The fixture is a fictional estate written by another suite tool. The run prints a summary,
most severe first, and writes the same document back with `scope-drift-trimmer/*` findings
added; the other tool's identities, findings and `x` data come through unchanged.

```text
sdt 0.1.1: estate.inventory.json, 8 identities, 15 grants, as of 2026-11-01T00:00:00.000Z
Findings: 1 critical, 3 high, 2 medium, 0 low, 4 info
  CRITICAL  legacy-invoice-sync: Dormant privileged identity with no owner: legacy-invoice-sync has not been used in 90 days and holds Mail.ReadWrite, Mail.Send
  ...
```

The same command reads AWS IAM, Entra ID, GitHub and Okta export files: `sdt analyze tests/fixtures/entra`
runs it on a fictional Entra export. `sdt merge <inventory.json> <inventory.json...>` combines what
several suite tools wrote by identity id, and `--csv <file>` writes an access-review spreadsheet, one
row per grant (both newer than npm's 0.1.1). In a built clone, `node dist/src/cli.js` does the same
without installing.

## 📖 Docs

How to use Scope Drift Trimmer once it's built lives on the [NHI Toolkit docs](https://nhi-toolkit.ai-automation-tools.dev/docs/), in the
Scope Drift Trimmer group.

| Page | What's on it |
|:---|:---|
| [**Run an analysis**](https://nhi-toolkit.ai-automation-tools.dev/docs/scope-drift-trimmer-analyze.html) | `sdt analyze` on an inventory or export files, `sdt merge` and the access-review CSV: the flags, exit codes, when each window ends, the summary for each fixture, and the Cronsole schedule |
| [**Export your data**](https://nhi-toolkit.ai-automation-tools.dev/docs/scope-drift-trimmer-exports.html) | The AWS CLI and PowerShell commands that export AWS IAM, Entra ID, GitHub and Okta, what each needs, and each one's window |
| [**Rule catalog**](https://nhi-toolkit.ai-automation-tools.dev/docs/scope-drift-trimmer-rules.html) | When each of the four rules fires and at what severity, and what each importer records as used, unused or unknown |

To run the review unattended, import a Cronsole template:
[**Inventory Access Review**](https://cronsole.ai-automation-tools.dev/#/t/scope-drift-trimmer-inventory-review) on an inventory another suite tool writes,
[**Export Folder Access Review**](https://cronsole.ai-automation-tools.dev/#/t/scope-drift-trimmer-export-review) on a folder of your AWS IAM, Entra ID or Okta exports, or
[the pack](https://cronsole.ai-automation-tools.dev/#/collection/scope-drift-trimmer) with both:
[Schedule it with Cronsole](https://nhi-toolkit.ai-automation-tools.dev/docs/scope-drift-trimmer-analyze.html#schedule-it-with-cronsole).
The catalog is built by `node scripts/build-registry.ts` into [`registry/`](registry/) and published to
`https://nhi-toolkit.ai-automation-tools.dev/registry/`, merged with the suite's other catalogs, where the gallery reads it.

## 🗂️ What's in here

| Folder | What's inside |
|:---|:---|
| [**📚 docs/**](docs/README.md) | The roadmap, the changelog, the spec and build plan, and ADR-001. How to use the tool is on the [docs site](https://nhi-toolkit.ai-automation-tools.dev/docs/). |
| [**🧩 src/**](src/) | The `sdt` CLI, the engine, the rules, the draft templates, the merge and the review CSV. One TypeScript core that the browser demo imports too. The inventory schema, its validator and the AWS, Entra, GitHub and Okta mappers come from the suite's [`packages/core`](../../packages/core/). |
| [**🧪 tests/**](tests/) | `node:test` suites, run with `npm test`, over fictional fixtures, including AWS, Entra, GitHub and Okta exports built from the documented response shapes. |
| [**⏱️ registry/**](registry/) | The Cronsole template catalog, written by `node scripts/build-registry.ts`. Don't edit it by hand. |
| [**🖥️ site/**](site/) | The demo page: `index.html`, the fictional `sample.inventory.json`, and `demo.ts`/`app.ts`, which import the engine from `src/`. `npm run build` writes it to `_site/`. |

## 🛠️ Development

```bash
npm run lint    # ESLint plus tsc --noEmit
npm test        # node --test
npm run build   # tsc to dist/, and the demo to _site/
```

CI also runs `sdt analyze` on the demo's planted estate and `scripts/check-inventory.ts` on the
result: the suite's schema in `packages/core` has to match the [published one](https://ai-automation-tools.dev/schemas/agent-inventory/v0.1.json),
the output has to validate, and `legacy-invoice-sync` has to be flagged `critical`.

CI runs `node scripts/build-registry.ts --check` too, which fails when `registry/` is stale or a
template runs anything but `analyze` with the documented flags. On a push to `main` that changes
`registry/`, `.github/workflows/publish-registry.yml` mirrors it to the homepage repo, and
`.github/workflows/registry-drift.yml` checks the hosted copy daily.

On every push to `main`, `.github/workflows/pages.yml` runs `npm run build`, stamps the page's
`<meta name="build">` with the commit and publishes `_site/` to GitHub Pages.

To add a rule or an adapter, start with [CONTRIBUTING.md](CONTRIBUTING.md).
Agents working this repo read [AGENTS.md](AGENTS.md) first. Security reports go through
[SECURITY.md](SECURITY.md), not public issues.

---

<p align="center">
  Built with <a href="https://www.typescriptlang.org/">TypeScript</a> · <a href="https://nhi-toolkit.ai-automation-tools.dev/docs/">Docs</a> · <a href="../../LICENSE">MIT License</a> · part of <a href="https://github.com/ai-automation-tools">ai-automation-tools</a>
</p>
