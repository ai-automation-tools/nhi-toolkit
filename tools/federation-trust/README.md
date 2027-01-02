# 🤝 Federation Trust

*Which cloud roles and apps trust more than the intended pipeline?* ·
[Suite README](../../README.md) · [Roadmap](../../docs/ROADMAP.md) ·
[Docs](https://nhi-toolkit.ai-automation-tools.dev/docs/hub-live.html#analyzers)

An analyzer over an NHI Toolkit inventory, usually the hub's linked view (`nhi export`). OWASP
NHI Top 10: NHI6, insecure cloud deployment configurations. A role a pipeline signs in to with OIDC
holds no secret to rotate: its trust decides who may use it.

It reads the trust core's mappers record from AWS role trust policies and Entra federated identity
credentials. GitHub Actions subjects are read in full; any other issuer is judged only for a
missing subject or a bare `*`.

| Rule | Severity | When |
|:---|:---|:---|
| `federation-trust/any-principal` | high | The trust allows any AWS principal, with no condition narrowing it |
| `federation-trust/no-subject` | high | An OIDC trust with no subject condition |
| `federation-trust/wildcard-subject` | high | The subject pattern matches any repository of an owner, or any owner |
| `federation-trust/any-ref` | medium | One repository, but any branch, tag or pull request |
| `federation-trust/pull-request` | medium | A `pull_request` subject on an identity with write or admin access |

Every severity becomes critical when the identity holds an admin grant. A note counts the roles and
apps with no trust detail, and the conditions it can't read, so neither reads as clean.

```sh
nhi export > estate.json
nhi-federation-trust estate.json          # one line per finding
nhi-federation-trust estate.json --json   # findings, drafted fixes and a summary
```

Exit codes: 0 nothing found, 3 findings, 2 bad input. `nhi mcp` runs it too. It reads one file,
makes no network call and changes nothing.

| | |
|:---|:---|
| Install | Not on npm until the next release: from a clone, `npm install && npm run build`, then `node tools/federation-trust/dist/cli.js` (Node 22.18+) |
| Engine | [`src/engine.ts`](src/engine.ts): `analyze(inventory)` |
| CLI | [`src/main.ts`](src/main.ts) |
| Demo | [`demo/`](demo/): `npm run build:demo` writes `_site/index.html` |
| Tests | `npm test` |
