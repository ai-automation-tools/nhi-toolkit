# nhi: the inventory hub

`@nhi-toolkit/hub`, CLI `nhi`. It syncs non-human identities from the systems that know them into
local snapshots and serves them to people and to the analyzers. File mode only so far: you export
a source's pages and `nhi sync` reads the folder. Live pulls, links across sources and the MCP
server come next ([roadmap](../../docs/ROADMAP.md), [ADR-002](../../docs/decisions/adr-002-live-inventory-hub.md)).

```sh
nhi sync entra:contoso --from ./entra-export   # <connector>:<name>; connectors: aws, entra, okta
nhi list --orphans                             # no owner recorded, or none on record
nhi show "azure-entra:sp/…"                    # one identity as JSON
nhi export --out estate.json                   # one schema v0.2 inventory for the analyzers
nhi diff entra:contoso                         # what changed since the sync before
sdt analyze estate.json
```

- **Snapshots** go to `$NHI_HOME/snapshots/<connector>/<name>/<syncedAt>.json` (default
  `~/.nhi`), append-only, the last 30 per instance. Folders are created `0700` and files `0600`;
  on Windows the user profile's ACL is the boundary.
- **The export folder** holds the same pages the [Scope Drift Trimmer export scripts](https://nhi-toolkit.ai-automation-tools.dev/docs/scope-drift-trimmer-exports.html)
  write, `exported-at.json` included. The data's time is the earliest a page records.
- **A sync writes nothing** when a page isn't the connector's, a value looks like a raw secret, or
  the result fails the schema.
- **The view** (`list`, `show`, `export`) is the newest snapshot of every instance, concatenated.
  Records from different sources are never merged.
- **`diff`** lists `+` added, `-` removed and `~` changed identities, grants and credentials
  (grants and credentials as `<identity>#<id>`). Use times (`lastUsedAt`) are only counted, and a
  partial sync never reports a removal. Name two snapshots to compare others.
- **Exit codes:** 0 ok, 1 nothing matched, 2 bad usage or an invalid input.

Source: `src/main.ts` (commands), `src/sync.ts` (pages to snapshot), `src/diff.ts` (two snapshots compared), `src/store.ts` (the
snapshot folder), `src/view.ts` (the current view), `src/connectors.ts` (connector ids and their
usage grade). Tests run with outbound connections blocked.
