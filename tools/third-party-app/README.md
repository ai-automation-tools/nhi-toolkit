# 🧩 Third-Party App

*Which apps from other publishers can administer or write to your tenant or org, and which are
unused?* · [Suite README](../../README.md) · [Roadmap](../../docs/ROADMAP.md)

An analyzer over an NHI Toolkit inventory, usually the hub's linked view (`nhi export`). OWASP
NHI Top 10: NHI3, vulnerable third-party NHI. It reads identities their connector tags
`third-party`:

- **Entra ID:** a service principal another tenant publishes. The home tenant is the one whose
  apps have a registration in the export, so export `applications` with the service principals.
  The publisher's tenant id and a verified publisher are named.
- **GitHub:** every app installation. GitHub's list doesn't name an app's owner, so an app the
  org built itself counts too.
- **Okta:** an API service integration from the Okta Integration Network, named by its publisher.
- **Google Workspace:** every OAuth app users granted access to, with how many users granted it.

| Rule | Severity | When |
|:---|:---|:---|
| `third-party-app/admin-access` | high | It holds an admin grant |
| `third-party-app/write-access` | medium | It holds a write grant, and no admin one |
| `third-party-app/unused` | medium | It holds grants and the source records no use in its window |

```sh
nhi export > estate.json
nhi-third-party estate.json          # one line per finding
nhi-third-party estate.json --json   # findings and a summary
```

`nhi mcp` runs it too (`run_analyzer`, `list_findings`). It reads one file, makes no network
call and changes nothing.

| | |
|:---|:---|
| Install | `npm install --global @nhi-toolkit/third-party-app` (Node 22.18+), then `nhi-third-party` |
| Engine | [`src/engine.ts`](src/engine.ts): `analyze(inventory)` |
| CLI | [`src/main.ts`](src/main.ts) |
| Tests | `npm test` |
