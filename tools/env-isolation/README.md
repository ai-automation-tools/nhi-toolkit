# 🌍 Env Isolation

*Which identities, grants and credentials work in production and in a non-production environment?* ·
[Suite README](../../README.md) · [Roadmap](../../docs/ROADMAP.md) ·
[Docs](https://nhi-toolkit.ai-automation-tools.dev/docs/hub-live.html#analyzers)

An analyzer over an NHI Toolkit inventory, usually the hub's linked view (`nhi export`). OWASP
NHI Top 10: NHI8, environment isolation. When one identity or secret works in dev and in prod, a
dev-side leak reaches production, and nothing in a per-identity listing shows it.

An identity's environment comes from an `env:<name>` tag, else from the patterns in an
`env-map.json` you pass (matched against its name or id; a grant's resource is matched the same
way), else it is unknown. Names normalise to `prod`, `staging`, `test` or `dev`; when several
match, `prod` wins. It never guesses from a similar name. The output says how many identities have
no environment, so a thin tagging job doesn't read as clean.

| Rule | Severity | When |
|:---|:---|:---|
| `env-isolation/nonprod-reaches-prod` | high | An identity in a non-prod environment holds a grant whose resource is prod |
| `env-isolation/identity-spans-envs` | high | An identity's own environment and its grants resolve to prod and another environment |
| `env-isolation/shared-credential-across-envs` | high | One credential fingerprint is held in two environments; revoked credentials don't count |
| `env-isolation/linked-across-envs` | medium | Linked (`same-as`) records carry different environments |

```sh
nhi export > estate.json
echo '{ "prod": ["/prod-", "^prod-"], "dev": ["/dev-"] }' > env-map.json
nhi-env-isolation estate.json --env-map env-map.json          # one line per finding
nhi-env-isolation estate.json --env-map env-map.json --json   # findings and a summary
```

Exit codes: 0 nothing found, 3 findings, 2 bad input. `nhi mcp` runs it too (`run_analyzer`,
`list_findings`), by tags only. It reads one file, makes no network call and changes nothing; it
reads fingerprints, never secret values.

| | |
|:---|:---|
| Install | Not on npm until the next release: from a clone, `npm install && npm run build`, then `node tools/env-isolation/dist/cli.js` (Node 22.18+) |
| Engine | [`src/engine.ts`](src/engine.ts): `analyze(inventory, envMap)` |
| CLI | [`src/main.ts`](src/main.ts) |
| Demo | [`demo/`](demo/): `npm run build:demo` writes `_site/index.html` |
| Tests | `npm test` |
