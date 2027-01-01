<a id="docs-top"></a>

<h1 align="center">📚 NHI Toolkit Docs</h1>

<p align="center">
  <em>The suite's roadmap, changelog and decisions, and where each analyzer keeps its own docs.</em>
</p>

<p align="center">
  <a href="ROADMAP.md"><img src="https://img.shields.io/badge/plan-ROADMAP-8B5CF6?style=for-the-badge" alt="Roadmap"></a>
  <a href="../README.md"><img src="https://img.shields.io/badge/↩-repository_root-6B7280?style=for-the-badge" alt="Repository root"></a>
</p>

---

## 🧰 Suite

| Document | What's inside |
|:---|:---|
| [**🗺️ ROADMAP.md**](ROADMAP.md) | The hub's roadmap: one core, then the inventory offline, then live connectors and the analyzers that need them. |
| [**📝 CHANGELOG.md**](CHANGELOG.md) | Suite-wide changes, newest first. |
| [**🔭 UPSTREAMS.md**](UPSTREAMS.md) | Every API, format and library the hub's connectors depend on, and where to check each. |
| [**📦 releasing.md**](releasing.md) | How to stage and publish the `@nhi-toolkit/*` packages to npm. |
| [**💡 ideas/**](ideas/README.md) | One spec per proposed analyzer. |
| [**⚖️ ADR-002**](decisions/adr-002-live-inventory-hub.md) | One inventory hub with read-only live connectors; the tools become analyzers. The connector rules and definition of done. |

## 🔑 Per-analyzer docs

Each analyzer keeps its own roadmap, changelog, and upstream notes under `tools/<tool>/docs/`.

| Analyzer | What's inside |
|:---|:---|
| [**ghost-grant**](../tools/ghost-grant/docs/README.md) | Roadmap, changelog, open questions, upstreams, the product spec and build plan, the inventory and the manifest format. |
| [**scope-drift-trimmer**](../tools/scope-drift-trimmer/docs/README.md) | Roadmap, changelog, upstreams, the product spec and build plan, the rules, ADR-001 and the prior-art check. |

`tools/unvaulted-privileged/`, `tools/orphan-owner/`, `tools/credential-age/`, `tools/prefer-federated/`, `tools/third-party-app/`, `tools/human-use/`, `tools/reuse/`, `tools/env-isolation/` and `tools/drift/` keep no docs folder: each has a README, and
their roadmap and changelog are this folder's.

<p align="right">(<a href="#docs-top">back to top</a>)</p>

---

<p align="center">
  <a href="../README.md">← Repository home</a> ·
  <a href="ROADMAP.md">Next: Roadmap →</a>
</p>
