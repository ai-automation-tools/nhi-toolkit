# 📈 Drift

*What access did a non-human identity gain since the last sync?* · [Suite README](../../README.md)
· [Roadmap](../../docs/ROADMAP.md)

An analyzer over two snapshots of one source, such as two files under
`$NHI_HOME/snapshots/<instance>/`. OWASP NHI Top 10: NHI5, overprivileged NHI. Only growth is
reported, so a partial sync can't raise a false finding. Rules, on identities active in the newer
snapshot:

| Rule | Severity | When |
|:---|:---|:---|
| `drift/admin-grant` | high | A grant added, or raised, to admin |
| `drift/write-grant` | medium | A grant added, or raised, to write |
| `drift/new-privileged-identity` | medium | An identity that wasn't there before, already holding admin |
| `drift/new-secret` | low | A secret issued to an identity that was already there |

```sh
nhi-drift before.json after.json          # one line per finding
nhi-drift before.json after.json --json   # findings and a summary
nhi diff aws:prod                         # every change, not only growth
```

`nhi mcp` runs it over each source's newest two snapshots (`run_analyzer`, `list_findings`). It
reads two files, makes no network call and changes nothing.

| | |
|:---|:---|
| Install | `npm install --global @nhi-toolkit/drift` (Node 22.18+), then `nhi-drift` |
| Engine | [`src/engine.ts`](src/engine.ts): `analyze(before, after)` |
| CLI | [`src/main.ts`](src/main.ts) |
| Tests | `npm test` |
