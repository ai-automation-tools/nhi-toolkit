# 🧑‍💻 Human Use

*Which non-human identities do people sign in through?* · [Suite README](../../README.md) ·
[Roadmap](../../docs/ROADMAP.md)

An analyzer over an NHI Toolkit inventory, usually the hub's linked view (`nhi export`). OWASP
NHI Top 10: NHI10, human use of NHI. Whoever signs in through an app built for unattended use
borrows its access, and their actions read as the app's in every log after. It reads identities
their connector tags `interactive-use:<date>`:

- **Entra ID:** an app holding application permissions and no delegated ones, whose sign-in
  report (`AuditLog.Read.All`, Entra ID P1 or P2) shows a delegated client sign-in inside the
  90-day window. Other sources don't record a person's presence yet; a note says so when nothing
  is tagged.

| Rule | Severity | When |
|:---|:---|:---|
| `human-use/interactive-sign-in` | medium; high when it holds an admin grant | A person signed in through it |

```sh
nhi export > estate.json
nhi-human-use estate.json          # one line per finding
nhi-human-use estate.json --json   # findings and a summary
```

`nhi mcp` runs it too (`run_analyzer`, `list_findings`). It reads one file, makes no network
call and changes nothing.

| | |
|:---|:---|
| Install | `npm install --global @nhi-toolkit/human-use` (Node 22.18+), then `nhi-human-use` |
| Engine | [`src/engine.ts`](src/engine.ts): `analyze(inventory)` |
| CLI | [`src/main.ts`](src/main.ts) |
| Tests | `npm test` |
