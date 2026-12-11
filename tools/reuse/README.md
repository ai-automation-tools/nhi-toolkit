# 🔁 Reuse

*Which secrets and vaulted accounts serve more than one workload?* · [Suite README](../../README.md)
· [Roadmap](../../docs/ROADMAP.md)

An analyzer over an NHI Toolkit inventory, usually the hub's linked view (`nhi export`). OWASP
NHI Top 10: NHI9, NHI reuse. When one secret serves several workloads, one leak exposes all of
them, one rotation breaks all of them, and the logs can't tell them apart.

| Rule | Severity | When |
|:---|:---|:---|
| `reuse/shared-vault-account` | medium | Two or more workloads can retrieve one vaulted account (Safeguard A2A registrations, read as `used-by` links) |
| `reuse/shared-credential` | high | The same credential fingerprint is on two or more active identities, from any source; revoked credentials don't count |

```sh
nhi export > estate.json
nhi-reuse estate.json          # one line per finding
nhi-reuse estate.json --json   # findings and a summary
```

`nhi mcp` runs it too (`run_analyzer`, `list_findings`). It reads one file, makes no network
call and changes nothing.

| | |
|:---|:---|
| Install | `npm install --global @nhi-toolkit/reuse` (Node 22.18+), then `nhi-reuse` |
| Engine | [`src/engine.ts`](src/engine.ts): `analyze(inventory)` |
| CLI | [`src/main.ts`](src/main.ts) |
| Tests | `npm test` |
