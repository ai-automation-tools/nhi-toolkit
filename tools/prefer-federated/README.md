# 🪪 Prefer Federated

*Which non-human identities sign in with a static secret where federation would do?*
· [Suite README](../../README.md) · [Roadmap](../../docs/ROADMAP.md)

An analyzer over an NHI Toolkit inventory, usually the hub's linked view (`nhi export`). OWASP
NHI Top 10: NHI4, insecure authentication. Rules, on active identities on clouds that offer
workload identity federation:

| Rule | Severity | When |
|:---|:---|:---|
| `prefer-federated/secret-beside-federation` | high | An Entra app has a federated identity credential and still holds a client secret |
| `prefer-federated/static-secret` | medium | An Entra client secret, an AWS access key or a Google Cloud user-managed key |

Certificates aren't counted: no secret crosses the wire. Each finding names what to move to: a
managed identity or federated credential on Entra ID, an IAM role assumed through OIDC on AWS,
Workload Identity Federation on Google Cloud.

```sh
nhi export > estate.json
nhi-prefer-federated estate.json          # one line per finding
nhi-prefer-federated estate.json --json   # findings and a summary
```

`nhi mcp` runs it too (`run_analyzer`, `list_findings`). It reads one file, makes no network
call and changes nothing.

| | |
|:---|:---|
| Install | `npm install --global @nhi-toolkit/prefer-federated` (Node 22.18+), then `nhi-prefer-federated` |
| Engine | [`src/engine.ts`](src/engine.ts): `analyze(inventory)` |
| CLI | [`src/main.ts`](src/main.ts) |
| Tests | `npm test` |
