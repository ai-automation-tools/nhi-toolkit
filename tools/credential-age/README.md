# ⏳ Credential Age

*Which secrets on non-human identities are too old, never expire, were never used, or outlived what they opened?*
· [Suite README](../../README.md) · [Roadmap](../../docs/ROADMAP.md)

An analyzer over an NHI Toolkit inventory, usually the hub's linked view (`nhi export`). OWASP
NHI Top 10: NHI7, long-lived secrets. Rules, on active identities' unrevoked, unexpired secrets:

| Rule | Severity | When |
|:---|:---|:---|
| `credential-age/too-old` | medium, high past 4× the limit | Not created or rotated within the limit (90 days; `--max-age`) |
| `credential-age/no-expiry` | low | An API key, access key or personal access token with no expiry |
| `credential-age/never-used` | medium | No recorded use (`lastUsedAt: null`) and over 30 days old |
| `credential-age/target-archived` | low | A secret whose target is archived (tag `target-archived`, e.g. a GitHub deploy key on an archived repo): delete it |

Age counts from `rotatedAt`, else `createdAt`; a secret with neither isn't judged, and a note
says how many. A secret a vault rotates on a schedule (a `rotationPolicy` that isn't `manual…`)
is left to the vault.

```sh
nhi export > estate.json
nhi-credential-age estate.json                  # one line per finding
nhi-credential-age estate.json --max-age 180    # a looser limit
nhi-credential-age estate.json --json           # findings and a summary
```

`nhi mcp` runs it too (`run_analyzer`, `list_findings`). It reads one file, makes no network
call and changes nothing.

| | |
|:---|:---|
| Install | `npm install --global @nhi-toolkit/credential-age` (Node 22.18+), then `nhi-credential-age` |
| Engine | [`src/engine.ts`](src/engine.ts): `analyze(inventory, { now, maxAgeDays })` |
| CLI | [`src/main.ts`](src/main.ts) |
| Tests | `npm test` |
