<a id="readme-top"></a>

<h1 align="center">🪪 NHI Toolkit</h1>

<p align="center">
  <em>One inventory of every non-human identity (service accounts, app registrations, bots, API keys,<br>AI agents, vaulted privileged accounts), pulled read-only from the systems that already know them.<br>It says who owns each one, what it can do, when it was last used and how sure we are,<br>then runs analyzers that draft the fix for a human to apply. Nothing here changes a thing.</em>
</p>

<p align="center">
  <a href="https://nhi-toolkit.ai-automation-tools.dev/"><strong>Homepage »</strong></a>
  ·
  <a href="https://nhi-toolkit-demo.ai-automation-tools.dev/"><strong>Live demos »</strong></a>
  ·
  <a href="docs/ROADMAP.md">Roadmap</a>
  ·
  <a href="https://github.com/ai-automation-tools/nhi-toolkit/issues">Report Bug</a>
  ·
  <a href="https://github.com/ai-automation-tools/nhi-toolkit/issues">Request Feature</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/analyzers-11-2ea44f?style=for-the-badge" alt="Analyzers: 11">
  <img src="https://img.shields.io/badge/sources-18-2ea44f?style=for-the-badge" alt="Sources: 18">
  <a href="https://nhi-toolkit-demo.ai-automation-tools.dev/"><img src="https://img.shields.io/badge/demos-live-2ea44f?style=for-the-badge" alt="Live demos"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2ea44f?style=for-the-badge" alt="License: MIT"></a>
</p>

---

## 🧭 The inventory hub

The core function is an **inventory hub** (CLI `nhi`): connectors pull from PAM, IGA,
cloud directories and SaaS over their own read APIs, or read the same pages from exported files,
link the same account across systems, and serve the result to people, to the analyzers below and
to AI agents over a read-only MCP server. Credentials are passed by reference, never stored;
every connector is read-only, enforced in code; file mode stays the default.
[ADR-002](docs/decisions/adr-002-live-inventory-hub.md) records the decision and the
[roadmap](docs/ROADMAP.md) the build order. [`packages/hub`](packages/hub/README.md)
syncs AWS, Entra ID, Okta, One Identity Safeguard, CyberArk Privilege Cloud, BeyondTrust Password Safe, Delinea Secret Server, SailPoint ISC, HashiCorp Vault, Kubernetes, Google Cloud, Google Workspace, GitHub, Slack, Salesforce, One Identity Manager, SCIM 2.0 servers
(IdentityIQ among them) and any system that can write a CSV from exported files into local
snapshots, and pulls Entra ID, Okta, AWS, Safeguard, CyberArk, BeyondTrust, Delinea, SailPoint ISC, Vault, Kubernetes, Google Cloud, Google Workspace, GitHub, Slack and Salesforce live, read-only. It links the same account across sources by exact keys (a vaulted
account, its IGA record), takes each one's owner by source precedence, exports one inventory for
the analyzers, shows what changed between syncs (`nhi diff`), and serves it all to AI agents over
a read-only MCP server (`nhi mcp`). GitHub has been run against a real org (2026-12-10); the other
connectors are built from public vendor docs and fictional data, and haven't yet been run against a
real tenant or appliance.

## 🧰 The analyzers

| Analyzer | Question it answers | Run it as | Docs |
|:---|:---|:---|:---|
| ✂️ [**Scope Drift Trimmer**](tools/scope-drift-trimmer/) | What was this identity granted, what did it use, how sure are we, and what's the trim? | `sdt analyze` | [README](tools/scope-drift-trimmer/README.md) · [demo](https://nhi-toolkit-demo.ai-automation-tools.dev/scope-drift-trimmer/) |
| 👻 [**GhostGrant**](tools/ghost-grant/) | We retired this agent. Are its credentials really dead, and do they stay dead? | `ghostgrant check` | [README](tools/ghost-grant/README.md) · [demo](https://nhi-toolkit-demo.ai-automation-tools.dev/ghost-grant/) |
| 🔐 [**Unvaulted Privileged**](tools/unvaulted-privileged/) | Which privileged identities hold a secret that no PAM vault holds? | `nhi-unvaulted` | [README](tools/unvaulted-privileged/README.md) |
| 🧭 [**Orphan Owner**](tools/orphan-owner/) | Which identities have no owner, an owner who left, or sources that disagree on the owner? | `nhi-orphans` | [README](tools/orphan-owner/README.md) |
| ⏳ [**Credential Age**](tools/credential-age/) | Which secrets are too old, never expire, were never used, or outlived what they opened? | `nhi-credential-age` | [README](tools/credential-age/README.md) |
| 🪪 [**Prefer Federated**](tools/prefer-federated/) | Which identities sign in with a static secret where federation would do? | `nhi-prefer-federated` | [README](tools/prefer-federated/README.md) |
| 🧩 [**Third-Party App**](tools/third-party-app/) | Which vendor apps can administer or write to your tenant or org, and which are unused? | `nhi-third-party` | [README](tools/third-party-app/README.md) |
| 🧑‍💻 [**Human Use**](tools/human-use/) | Which non-human identities do people sign in through? | `nhi-human-use` | [README](tools/human-use/README.md) |
| 🔁 [**Reuse**](tools/reuse/) | Which secrets and vaulted accounts serve more than one workload? | `nhi-reuse` | [README](tools/reuse/README.md) |
| 🌍 [**Env Isolation**](tools/env-isolation/) | Which identities, grants and credentials work in production and in a non-production environment? | `nhi-env-isolation` | [README](tools/env-isolation/README.md) · [demo](https://nhi-toolkit-demo.ai-automation-tools.dev/env-isolation/) |
| 🤝 [**Federation Trust**](tools/federation-trust/) | Which cloud roles and apps trust more than the intended pipeline? | `nhi-federation-trust` | [README](tools/federation-trust/README.md) · [demo](https://nhi-toolkit-demo.ai-automation-tools.dev/federation-trust/) |
| 📈 [**Drift**](tools/drift/) | What access did an identity gain since the last sync? | `nhi-drift` | [README](tools/drift/README.md) |

They share the Agent Security Suite's [inventory format](https://ai-automation-tools.dev/schemas/agent-inventory/v0.2.json),
one copy of it in [`packages/core`](packages/core/), so one tool's output is the next one's input: Scope Drift Trimmer flags a dormant identity, you
retire it, and GhostGrant proves the retirement held.

Each tool's README has its own **Responsible use** section. Run them only on tenants and exports
you own or are authorized to review.

## 🚀 Quick start

Everything is on npm under [`@nhi-toolkit`](https://www.npmjs.com/org/nhi-toolkit), for Node 22.18 or newer:

```bash
npm install --global @nhi-toolkit/hub    # nhi, the inventory hub; nhi mcp runs every analyzer
npm install --global @nhi-toolkit/credential-age @nhi-toolkit/orphan-owner   # any analyzer CLI you want
```

| Package | Command |
|:---|:---|
| `@nhi-toolkit/hub` | `nhi` |
| `@nhi-toolkit/scope-drift-trimmer` | `sdt` |
| `@nhi-toolkit/ghost-grant` | `ghostgrant` |
| `@nhi-toolkit/unvaulted-privileged` | `nhi-unvaulted` |
| `@nhi-toolkit/orphan-owner` | `nhi-orphans` |
| `@nhi-toolkit/credential-age` | `nhi-credential-age` |
| `@nhi-toolkit/prefer-federated` | `nhi-prefer-federated` |
| `@nhi-toolkit/third-party-app` | `nhi-third-party` |
| `@nhi-toolkit/human-use` | `nhi-human-use` |
| `@nhi-toolkit/reuse` | `nhi-reuse` |
| `@nhi-toolkit/env-isolation` (on npm from the next release; until then run it from a clone) | `nhi-env-isolation` |
| `@nhi-toolkit/federation-trust` (on npm from the next release; until then run it from a clone) | `nhi-federation-trust` |
| `@nhi-toolkit/drift` | `nhi-drift` |
| `@nhi-toolkit/core` | library: schema, validator, types, mappers |

To work on the toolkit, build it from a clone:

```bash
git clone https://github.com/ai-automation-tools/nhi-toolkit.git
cd nhi-toolkit
npm install        # one install for every workspace (npm workspaces)
npm run build      # builds the hub and every analyzer
npm test           # tests core, the hub and every analyzer
```

Then sync a source with the hub (`nhi sync <connector>:<name> --from <folder>`, or live from
`$NHI_HOME/config.json`; see the [hub README](packages/hub/README.md)), export it with `nhi export`, and run
an analyzer over the export, or run a tool from its folder as its README shows.

## 🗂️ What's in here

| Path | What it is |
|:---|:---|
| [`packages/core/`](packages/core/README.md) | `@nhi-toolkit/core`: the inventory schema (v0.1 and v0.2), its validator, its types, the source mappers and the shared hygiene helpers. Browser-safe; every analyzer and demo imports it |
| [`packages/hub/`](packages/hub/README.md) | `@nhi-toolkit/hub`, CLI `nhi`: sync sources into local snapshots, list, show, export and diff them, pull fifteen sources live, and serve it all over a read-only MCP server (`nhi mcp`) |
| [`tools/<tool>/`](tools/) | One folder per analyzer: its own `package.json`, source, tests, demo page, docs, Cronsole catalog and `SECURITY.md` |
| [`site/`](site/) | The demo index that links each tool's demo |
| [`docs/`](docs/README.md) | The suite [roadmap](docs/ROADMAP.md) (the hub's), [changelog](docs/CHANGELOG.md) and [decisions](docs/decisions/adr-002-live-inventory-hub.md). Each analyzer keeps its own under `tools/<tool>/docs/` |
| [`.github/workflows/`](.github/workflows/) | CI over every tool (Ubuntu and Windows), the demo site, and the Cronsole catalog publish and drift checks |

## ➕ Adding an analyzer

A new non-human-identity analyzer comes here as `tools/<name>/`, not as a new repo. It reads
inventory JSON, takes the schema and types from `@nhi-toolkit/core` (never a copy), and maps each
rule to the OWASP NHI Top 10. It needs a `package.json` with `test` and `lint` scripts (and
`build` if it has one; the root runs them across every workspace), a demo that uses relative paths only, a row in the table above, a link in
[`site/index.html`](site/index.html), and a copy step in [`pages.yml`](.github/workflows/pages.yml).

## 📄 License

MIT. See [LICENSE](LICENSE).

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

<p align="center">
  <a href="docs/README.md">Docs</a> · <a href="SECURITY.md">Security</a> · <a href="LICENSE">License</a>
</p>
