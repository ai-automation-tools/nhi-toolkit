# @nhi-toolkit/core

The one copy of the Agent Security Suite's inventory format, and the code every part of the
toolkit shares: the schema, its validator and types, the source mappers, and the linking and
ownership rules. The hub (`nhi`), every analyzer and the demos import it; nothing vendors a copy.
Browser-safe: no Node built-ins under `src/`, because the demos load it as-is.
· [Suite README](../../README.md) · [Hub](../hub/README.md) · [Roadmap](../../docs/ROADMAP.md)

```sh
npm install @nhi-toolkit/core      # Node 22.18+, ESM only, no runtime dependencies
```

```js
import { validateInventory, entraMapper } from "@nhi-toolkit/core";
import schema from "@nhi-toolkit/core/schema-v0.2.json" with { type: "json" };   // or schema.json for v0.1
```

**Releasing:** bump `version` in `package.json`, then `npm run build -w packages/core` (compiles
`src/` into `dist/` with type declarations and writes a publish-only `package.json`) and
`npm publish packages/core/dist`. Inside this repo every workspace keeps importing `src/*.ts`.

| File | What it holds |
|:---|:---|
| [`schema/agent-inventory.schema.json`](schema/agent-inventory.schema.json) | Schema v0.1, as published at `ai-automation-tools.dev/schemas/agent-inventory/v0.1.json` |
| [`schema/agent-inventory-v0.2.schema.json`](schema/agent-inventory-v0.2.schema.json) | Schema v0.2, published at `ai-automation-tools.dev/schemas/agent-inventory/v0.2.json`: v0.1 plus optional fields (sources, syncs, links, correlation keys, usage level, owner `active`) |
| `src/schema.ts` | `validateInventory`, for either version |
| `src/types.ts` | `Inventory`, `Identity`, `Grant`, `Credential`, `Owner`, `Finding` and the rest |
| `src/mapper.ts` | The `Mapper` shape: `accepts(page)` and `parse(files)` into identities |
| `src/sources/*.ts` | One mapper per source (below) |
| `src/correlate.ts` | Exact correlation keys (`sid`, `dn`, `upn`, `pam`, `appid`, `email`) and the links they make: `vaulted-by`, `governed-by`, `same-as`. Records are linked, never merged |
| `src/ownership.ts` | Owner by source precedence (IGA, then PAM, then the directory or platform, configurable), keeping disagreements as conflicts |
| `src/secrets.ts` | The secret-shape scan every sync runs, and `clean()` for names that may reach a model |
| `src/json.ts` | `readJson`, `isoTime` and `InventoryError` |

## Mappers

Each reads the pages its source's API returns, as the hub's live pull or an export writes them.
Its file header names the pages and the vendor docs it was built from; the source's page on the
[docs site](https://nhi-toolkit.ai-automation-tools.dev/docs/hub-live.html#sources) has the export commands.

| Mapper | Source |
|:---|:---|
| `awsMapper` | AWS IAM roles and policies; IAM users and access keys |
| `entraMapper` | Microsoft Entra ID service principals, app registrations, credentials, sign-ins |
| `oktaMapper` | Okta service apps, scope grants, System Log, API tokens, API service integrations, registered AI agents and their key ids |
| `gcpMapper` | Google Cloud service accounts, keys, IAM bindings, last authentication |
| `kubernetesMapper` | Kubernetes service accounts, RBAC bindings, legacy token Secrets (metadata only) |
| `githubMapper` | GitHub app installations, fine-grained tokens, SSO credentials, deploy keys |
| `workspaceMapper` | Google Workspace OAuth grants and app-specific passwords |
| `slackMapper` | Slack bot users and the app install log |
| `salesforceMapper` | Salesforce API Only users, permission sets, connected apps, OAuth token use |
| `safeguardMapper` | One Identity Safeguard asset accounts and A2A registrations |
| `cyberarkMapper` | CyberArk Privilege Cloud accounts |
| `beyondtrustMapper` | BeyondTrust Password Safe managed systems and accounts |
| `delineaMapper` | Delinea Secret Server secret summaries and owners |
| `vaultMapper` | HashiCorp Vault identity entities, AppRole roles and secret-ID metadata |
| `sailpointMapper` | SailPoint Identity Security Cloud machine accounts, entitlements and owners |
| `oneIdentityManagerMapper` | One Identity Manager service and machine identities, AD accounts and groups |
| `scimMapper` | Any SCIM 2.0 server's users and groups, with a `scim-map.json` |
| `csvMapper` | Any CSV, with a `csv-map.json` |

A new source is a mapper here plus fictional fixtures under `tests/fixtures/<source>/` and a test;
its live pull, if any, goes in `packages/hub`.
