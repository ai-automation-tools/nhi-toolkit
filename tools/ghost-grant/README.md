<a id="readme-top"></a>

<h1 align="center">👻 GhostGrant</h1>

<p align="center">
  <em>You retired the AI agent. GhostGrant checks that its GitHub, AWS and Slack credentials<br>actually stopped working, then checks again at 24 hours, 7 days, 30 days and 90 days.</em>
</p>

<p align="center">
  <a href="https://nhi-toolkit.ai-automation-tools.dev/docs/"><strong>Explore the docs »</strong></a>
</p>

<p align="center">
  <a href="https://nhi-toolkit-demo.ai-automation-tools.dev/ghost-grant/">View Demo</a>
  ·
  <a href="docs/ROADMAP.md">Roadmap</a>
  ·
  <a href="https://github.com/ai-automation-tools/nhi-toolkit/issues">Report Bug</a>
  ·
  <a href="https://github.com/ai-automation-tools/nhi-toolkit/issues">Request Feature</a>
</p>

<p align="center">
  <a href="https://nhi-toolkit-demo.ai-automation-tools.dev/ghost-grant/"><img src="https://img.shields.io/badge/live_demo-ghost--grant--demo.ai--automation--tools.dev-2ea44f?style=for-the-badge&logo=github&logoColor=white" alt="Live demo at nhi-toolkit-demo.ai-automation-tools.dev/ghost-grant/"></a>
  <img src="https://img.shields.io/badge/status-MVP_Prototype-F59E0B?style=for-the-badge" alt="Status: MVP prototype">
  <a href="docs/ROADMAP.md"><img src="https://img.shields.io/badge/plan-ROADMAP-8B5CF6?style=for-the-badge" alt="Roadmap"></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-2ea44f?style=for-the-badge" alt="License: MIT"></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-6.0-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/Node.js-22.18+-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 22.18+">
  <img src="https://img.shields.io/badge/providers-GitHub_·_Slack_·_AWS_·_Okta_·_Google-6B7280?style=flat-square" alt="Providers: GitHub, Slack, AWS, Okta, Google Workspace">
</p>

---

> [!WARNING]
> **GitHub and Slack are wired up so far.** `check --live` asks GitHub and Slack; AWS,
> Okta and Google Workspace answer `unknown` until their adapters land.
> See the [roadmap](docs/ROADMAP.md).

## 💡 What it's for

When a team shuts down an AI agent, somebody clicks revoke on its tokens and keys and
moves on. Nobody goes back to see whether the GitHub token still answers, whether the AWS
key got cached into some other job, or whether the Slack bot quietly came back after a
reinstall. GhostGrant does the going back.

You write a YAML manifest naming the credentials the agent held: type and identifier, never
the secret itself. GhostGrant asks each provider's own introspection endpoint whether each
one is dead, records the answer, and asks again at 24h, 7d, 30d and 90d. If a credential
flips from dead to alive between checks, it raises an alert. At the end you get a dated
report saying what was checked and what happened.

It is a local CLI. There's no GhostGrant server, no account, and no telemetry.

## 📊 Features

| Feature | Status |
|:---|:---|
| **`ghostgrant decommission <manifest>`** | ✅ Records a decommission entry with a timestamp and the manifest's checksum. [Manifest format](https://nhi-toolkit.ai-automation-tools.dev/docs/ghost-grant-manifest.html) |
| **`ghostgrant check --mock`** | ✅ Runs every check that's due against canned responses and prints alive/dead |
| **`ghostgrant check --live`** | ✅ GitHub: asks `GET /user` with each token you pipe in. 200 is alive, 401 is dead, a timeout, 5xx or rate limit is unknown. [Live checks](https://nhi-toolkit.ai-automation-tools.dev/docs/ghost-grant-checks.html#live-checks) |
| **Slack adapter** | ✅ `check --live` asks Slack's `auth.test`. `ok: true` is alive; `invalid_auth`, `token_revoked`, `token_expired` or `account_inactive` is dead; any other error, a 429, 5xx or timeout is unknown. |
| **Re-check windows and flip alerts** | ✅ Each `check` runs the window that's due (at decommission, then 24h, 7d, 30d, 90d) and skips records with nothing due. Dead-to-alive prints an `ALERT` and goes to `alerts.log`. |
| **`ghostgrant report <agent>`** | ✅ A dated plain-text report of every check for one agent and what it found, or the same data with `--json`. [Reports](https://nhi-toolkit.ai-automation-tools.dev/docs/ghost-grant-reports.html) |
| **Agent Security Suite inventories** | ✅ `ghostgrant import <inventory.json>` records every retired identity in the suite's shared format; `ghostgrant export --format inventory` writes the checks back as `lastVerifiedDeadAt` and `critical` findings. Both validate against the vendored schema. [Suite inventories](https://nhi-toolkit.ai-automation-tools.dev/docs/ghost-grant-inventory.html) |
| **AWS IAM, Okta, Google Workspace** | Slices 5 to 7 |
| **Static demo dashboard** | ✅ `site/` renders a bundled report for a fictional agent (GitHub credentials, every window, one flip) with the CLI's own `Report` type. `npm run build` writes it to `_site/site/`, and the Pages workflow publishes it to [nhi-toolkit-demo.ai-automation-tools.dev/ghost-grant/](https://nhi-toolkit-demo.ai-automation-tools.dev/ghost-grant/) on every push to `main`. The page links the same sample as a downloadable inventory |

## 🚫 What it won't do

These are out of scope on purpose, so please don't open an issue asking for them. The
[spec](docs/product/spec.md#explicitly-out-of-scope-wont-this-version) says why.

- **Revoke or rotate anything.** GhostGrant only asks read-only introspection endpoints. It
  never holds a credential that can change anything at a provider.
- **Sign or "attest" its reports.** A report says what was checked and what each provider
  answered. It isn't audit-grade or compliance evidence.
- **Run as a hosted service.** No server, no dashboard, no account, no billing. The demo
  page is static.
- **Support providers beyond the five.** GitHub, Slack, AWS IAM, Okta and Google Workspace,
  and nothing else this version.

## 🤝 Responsible use

- **Check only what's yours.** Point GhostGrant at agents you retired, using credentials you
  are authorised to test. Asking a provider whether someone else's token works isn't what
  it's for.
- **`--live` sends each token once, to its own provider, and stores nothing.** A token you
  pipe in goes to the one provider whose credential it matches, for that run only. It never
  reaches a record, a report, a log line or an error message.
- **Tokens never go in a manifest.** A manifest names each credential by provider, type, a
  visible prefix and a salted hash. `decommission` refuses anything that looks like a raw
  token, without echoing it. [Manifest format](https://nhi-toolkit.ai-automation-tools.dev/docs/ghost-grant-manifest.html)
- **A report isn't compliance evidence.** It says what was checked and what each provider
  answered, on the dates it ran. It isn't signed, attested or audit-grade.

## 🚀 Quick start

```bash
# 1. Clone the suite and install (Node 22.18 or newer); GhostGrant lives in tools/ghost-grant
git clone https://github.com/ai-automation-tools/nhi-toolkit.git
cd nhi-toolkit && npm install && cd tools/ghost-grant

# 2. Build the CLI into dist/ and the demo page into _site/site/
npm run build

# 3. Record the example manifest and check it in mock mode
node dist/cli.js decommission examples/manifest.yaml
node dist/cli.js check --mock
node dist/cli.js report billing-bot --mock

# 4. Tests and lint
npm test && npm run lint
```

`node dist/cli.js --help` lists every command and flag, and `--version` prints the version.
Records live under `$GHOSTGRANT_HOME` (default `~/.ghostgrant`); point it somewhere else to
try things without touching your real records.

## 📖 Docs

How to use GhostGrant once it's built lives on the [NHI Toolkit docs](https://nhi-toolkit.ai-automation-tools.dev/docs/), in the
GhostGrant group. In those pages `ghostgrant` means `node dist/cli.js` here until it's on npm.

| Page | What's on it |
|:---|:---|
| [**Manifest format**](https://nhi-toolkit.ai-automation-tools.dev/docs/ghost-grant-manifest.html) | The manifest's fields, what gets rejected, and where records and alerts are kept |
| [**Checks and alerts**](https://nhi-toolkit.ai-automation-tools.dev/docs/ghost-grant-checks.html) | `check --mock` and `--live`, piping tokens, what each provider answers, the re-check windows, flip alerts, exit codes and the Cronsole schedules |
| [**Reports**](https://nhi-toolkit.ai-automation-tools.dev/docs/ghost-grant-reports.html) | `report` as text and `--json`, and what each verdict means |
| [**Suite inventories**](https://nhi-toolkit.ai-automation-tools.dev/docs/ghost-grant-inventory.html) | `import`, `export --format inventory`, fingerprint pairing and handing the export to ASCC |

To run it unattended, import the Cronsole templates
[**Daily Credential Re-check**](https://cronsole.ai-automation-tools.dev/#/t/ghost-grant-recheck) and
[**Weekly Report**](https://cronsole.ai-automation-tools.dev/#/t/ghost-grant-report), or
[both as a pack](https://cronsole.ai-automation-tools.dev/#/collection/ghost-grant):
[Schedule it with Cronsole](https://nhi-toolkit.ai-automation-tools.dev/docs/ghost-grant-checks.html#schedule-it-with-cronsole).

## 🗂️ What's in here

| Folder | What's inside |
|:---|:---|
| [**📚 docs/**](docs/README.md) | The roadmap, the changelog, and the product spec and build plan. How to use the tool is on the [docs site](https://nhi-toolkit.ai-automation-tools.dev/docs/). |
| [**🧰 src/**](src/README.md) | The CLI source. |
| [**📝 examples/**](examples/manifest.yaml) | A sample manifest for a fictional agent, used in the quick start. |
| [**🧩 schemas/**](schemas/agent-inventory.schema.json) | The Agent Security Suite inventory schema v0.1, vendored unedited. Import and export validate against it. |
| [**🖥️ site/**](site/app.ts) | The static demo page: a bundled report for a fictional agent, rendered with the `Report` type from `src/`. |
| [**⏱️ registry/**](registry/index.json) | The Cronsole template catalog, written by `node scripts/build-registry.ts` (`--check` fails when it's stale). Don't edit it by hand. |
| [**🤖 skills/**](skills/ghost-grant/SKILL.md) | An agent skill that teaches Claude Code, Codex and other coding agents to install and run GhostGrant and read its output. Copy `skills/ghost-grant/` into your agent's skills folder. |
| [**🧪 tests/**](tests/cli.test.ts) | Tests for `node --test`, run straight from TypeScript. |
| [**🔒 SECURITY.md**](SECURITY.md) | How to report a vulnerability, and why every token-shaped fixture here is fake. |
| [**⚙️ .github/workflows/**](../../.github/workflows/ci.yml) | CI: `npm ci`, lint, test and build on every push to `main` and every PR. `pages.yml` deploys the demo page on every push to `main`. `publish-registry.yml` mirrors `registry/` into the homepage repo when it changes on `main`, and `registry-drift.yml` checks the hosted copy daily. |
| [**🤖 AGENTS.md**](AGENTS.md) | Standing orders for the agent that works the roadmap each week. Claude Code reads it directly too. |

## 🔗 Related repositories

| Repo | How it relates |
|:---|:---|
| [**ai-automation-tools**](https://github.com/ai-automation-tools) | The org this lives in. Its other tools are listed on the profile page. |
| [**CloakScan**](https://github.com/ai-automation-tools/cloakscan) | Another agent-security tool in the org. GhostGrant checks that a retired agent's credentials stopped working; CloakScan checks the pages a live agent reads for hidden instructions. |
| [**AI Security Command Center**](https://github.com/ai-automation-tools/ai-security-command-center) | The suite's enforcing tool: a Claude Code hook that asks Cedar policy before each tool call. `ascc inventory --import` reads GhostGrant's inventory export, so the retired identities you check here show up in its inventory. See [Use it with ASCC](https://nhi-toolkit.ai-automation-tools.dev/docs/ghost-grant-inventory.html#use-it-with-ascc). |

---

<p align="center">
  Built with <a href="https://www.typescriptlang.org/">TypeScript</a> on <a href="https://nodejs.org/">Node.js</a> · <a href="https://nhi-toolkit.ai-automation-tools.dev/docs/">Docs</a> · <a href="../../LICENSE">MIT License</a>
</p>

<p align="right">(<a href="#readme-top">back to top</a>)</p>
