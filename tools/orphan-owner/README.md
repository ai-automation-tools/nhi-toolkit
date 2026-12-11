# 🧭 Orphan Owner

*Which non-human identities have no owner, an owner who has left, or sources that disagree on
the owner?* · [Suite README](../../README.md) · [Roadmap](../../docs/ROADMAP.md)

An analyzer over an NHI Toolkit inventory, usually the hub's linked view (`nhi export`), where
each linked account's owner has already been taken by source precedence. OWASP NHI Top 10: NHI1,
improper offboarding. Rules, on active identities:

| Rule | Severity | When |
|:---|:---|:---|
| `orphan-owner/no-owner` | high | A source says there is no owner (`owner: null`) |
| `orphan-owner/owner-left` | high | The owner's own account is disabled in the source (`owner.active: false`, e.g. a leaver in the IGA) |
| `orphan-owner/owner-unknown` | low | No source records an owner at all |
| `orphan-owner/owner-conflict` | medium | Linked sources name different people (the hub's `x.nhi-hub.ownerConflicts`) |

Records the hub links as one account are reported once, on the directory or platform record.

```sh
nhi export > estate.json
nhi-orphans estate.json          # one line per finding
nhi-orphans estate.json --json   # findings and a summary
```

`nhi mcp` runs it too (`run_analyzer`, `list_findings`). It reads one file, makes no network
call and changes nothing.

| | |
|:---|:---|
| Install | `npm install --global @nhi-toolkit/orphan-owner` (Node 22.18+), then `nhi-orphans` |
| Engine | [`src/engine.ts`](src/engine.ts): `analyze(inventory)` |
| CLI | [`src/main.ts`](src/main.ts) |
| Tests | `npm test` |
