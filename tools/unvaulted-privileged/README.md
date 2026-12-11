# 🔐 Unvaulted Privileged

*Which privileged non-human identities hold a secret that no PAM vault holds?* ·
[Suite README](../../README.md) · [Roadmap](../../docs/ROADMAP.md)

An analyzer over an NHI Toolkit inventory, usually the hub's linked view (`nhi export`). An
identity is reported when it is active and privileged (kind `privileged-account`, or any grant
with access `admin`), holds a secret (a recorded password, key, token or certificate; a directory
account is presumed to have a password), and has no `vaulted-by` link to a PAM record and no
credential its own source marks as vaulted. OWASP NHI Top 10: NHI7, long-lived secrets.

It needs a PAM source in the inventory (`nhi sync safeguard:<name>`); without one it reports
nothing and says why. PAM and IGA records themselves are never reported.

```sh
nhi export > estate.json
nhi-unvaulted estate.json          # one line per finding
nhi-unvaulted estate.json --json   # findings, notes and a summary
```

`nhi mcp` runs it too (`run_analyzer`, `list_findings`). It reads one file, makes no network
call and changes nothing: each finding carries a remediation for a human to review and run.

| | |
|:---|:---|
| Install | `npm install --global @nhi-toolkit/unvaulted-privileged` (Node 22.18+), then `nhi-unvaulted` |
| Engine | [`src/engine.ts`](src/engine.ts): `analyze(inventory)`, rule `unvaulted-privileged/no-vault` |
| CLI | [`src/main.ts`](src/main.ts) |
| Tests | `npm test` (fictional Entra and Safeguard pages from `packages/core/tests/fixtures/`) |
