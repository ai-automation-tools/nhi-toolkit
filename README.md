<a id="readme-top"></a>

<h1 align="center">🪪 NHI Toolkit</h1>

<p align="center">
  <em>Tools for the access that AI agents, bots and service accounts hold, from the first grant<br>to the day they're retired. Each one reads what you export and drafts; none of them changes a thing.</em>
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
  <img src="https://img.shields.io/badge/tools-2-2ea44f?style=for-the-badge" alt="Tools: 2">
  <a href="https://nhi-toolkit-demo.ai-automation-tools.dev/"><img src="https://img.shields.io/badge/demos-live-2ea44f?style=for-the-badge" alt="Live demos"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2ea44f?style=for-the-badge" alt="License: MIT"></a>
</p>

---

## 🧰 The tools

| Tool | Question it answers | Run it as | Docs |
|:---|:---|:---|:---|
| ✂️ [**Scope Drift Trimmer**](tools/scope-drift-trimmer/) | What was this identity granted, what did it use, how sure are we, and what's the trim? | `sdt analyze` | [README](tools/scope-drift-trimmer/README.md) · [demo](https://nhi-toolkit-demo.ai-automation-tools.dev/scope-drift-trimmer/) |
| 👻 [**GhostGrant**](tools/ghost-grant/) | We retired this agent. Are its credentials really dead, and do they stay dead? | `ghostgrant check` | [README](tools/ghost-grant/README.md) · [demo](https://nhi-toolkit-demo.ai-automation-tools.dev/ghost-grant/) |

They share the Agent Security Suite's [inventory format](https://ai-automation-tools.dev/schemas/agent-inventory/v0.1.json),
so one tool's output is the next one's input: Scope Drift Trimmer flags a dormant identity, you
retire it, and GhostGrant proves the retirement held.

Each tool's README has its own **Responsible use** section. Run them only on tenants and exports
you own or are authorized to review.

## 🚀 Quick start

Neither tool is on npm yet. Build both from a clone, with Node 22.18 or newer:

```bash
git clone https://github.com/ai-automation-tools/nhi-toolkit.git
cd nhi-toolkit
npm install        # one install for every tool (npm workspaces)
npm run build      # builds every tool
npm test           # tests every tool
```

Then run a tool from its folder, as its README shows: `cd tools/scope-drift-trimmer` or
`cd tools/ghost-grant`.

## 🗂️ What's in here

| Path | What it is |
|:---|:---|
| [`tools/<tool>/`](tools/) | One folder per tool: its own `package.json`, source, tests, demo page, docs, Cronsole catalog and `SECURITY.md` |
| [`site/`](site/) | The demo index that links each tool's demo |
| [`docs/`](docs/README.md) | The suite [roadmap](docs/ROADMAP.md) and [changelog](docs/CHANGELOG.md). Each tool keeps its own under `tools/<tool>/docs/` |
| [`.github/workflows/`](.github/workflows/) | CI over every tool (Ubuntu and Windows), the demo site, and the Cronsole catalog publish and drift checks |

## ➕ Adding a tool

A new non-human-identity tool comes here as `tools/<name>/`, not as a new repo. It needs a
`package.json` with `build`, `test` and `lint` scripts (the root runs them across every
workspace), a demo that uses relative paths only, a row in the table above, a link in
[`site/index.html`](site/index.html), and a copy step in [`pages.yml`](.github/workflows/pages.yml).

## 📄 License

MIT. See [LICENSE](LICENSE).

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

<p align="center">
  <a href="docs/README.md">Docs</a> · <a href="SECURITY.md">Security</a> · <a href="LICENSE">License</a>
</p>
