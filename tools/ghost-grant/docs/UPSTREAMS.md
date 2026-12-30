# Upstreams

Every external service, tool, and platform GhostGrant depends on, what the code assumes about
each, and where to check whether that assumption still holds. The biweekly **Ghost-Grant
Upstream Check** routine (`upstream/auto-*` PRs) works from this file. Keep it current by hand
too: a new provider adapter is a new row.

GhostGrant is a local, read-only CLI plus a static demo page. It has no backend. Its only
outbound calls are the providers' own introspection endpoints, listed below. The GitHub,
Slack and AWS IAM adapters exist in `src/adapters.ts` today.

**Last checked** is filled in by the routine, and only with a date it actually read the
source. `—` means never checked.

## Provider endpoints

| Upstream | What the code assumes | Code | Check at | Last checked |
|:---|:---|:---|:---|:---|
| **GitHub REST API: `GET /user`** | `GET https://api.github.com/user` with `Authorization: Bearer <token>` and `X-GitHub-Api-Version: 2026-03-10`. Also sends `Accept: application/vnd.github+json` and a `User-Agent`. Status 200 means alive, 401 means dead; any other status, a timeout or a network error is `unknown`, never dead. None of the version's breaking changes touches `GET /user`. A retired version answers `410 Gone`, which reads as `unknown` (tested), so a pinned version past its end of support stops every GitHub check from coming back clean; `2026-03-10` has no end-of-support date yet | `src/adapters.ts` | docs.github.com/en/rest/users/users#get-the-authenticated-user; docs.github.com/en/rest/about-the-rest-api/api-versions; docs.github.com/en/rest/about-the-rest-api/breaking-changes | 2026-12-29 |
| **Slack Web API: `auth.test`** | `POST https://slack.com/api/auth.test` with `Authorization: Bearer <token>`. HTTP 200 with `ok: true` is alive; the body errors `invalid_auth`, `token_revoked`, `token_expired` and `account_inactive` are dead; any other error, a non-200 status, a timeout or a non-JSON body is `unknown`, never dead | `src/adapters.ts` (`slack`, `SLACK_DEAD`) | docs.slack.dev/reference/methods/auth.test | 2026-12-29 |
| **AWS STS: `GetCallerIdentity`** | `POST https://sts.amazonaws.com/` with `Action=GetCallerIdentity&Version=2011-06-15`, signed with Signature Version 4 for `us-east-1`/`sts`, plus `X-Amz-Security-Token` for a temporary key. HTTP 200 with `<GetCallerIdentityResult>` is alive; HTTP 403 with `<Code>` `InvalidClientTokenId` or `ExpiredToken` (documented as `ExpiredTokenException`) is dead; anything else is `unknown`, never dead. No permission is needed and no policy can deny it. Access key IDs are `AKIA` or `ASIA` plus 16 characters, secrets 40. The global endpoint knows commercial AWS keys only | `src/adapters.ts` (`aws`, `signSts`, `AWS_DEAD`) | docs.aws.amazon.com/STS/latest/APIReference/API_GetCallerIdentity.html; docs.aws.amazon.com/STS/latest/APIReference/CommonErrors.html | 2026-12-29 |

## Platform and tools

| Upstream | What the code assumes | Code | Check at | Last checked |
|:---|:---|:---|:---|:---|
| **Node.js** | `engines.node: ">=22.18"`: relies on Node stripping TypeScript types by default, the built-in `fetch`, and `node --test`. CI and the Pages workflow pin Node 22, which reaches end of life on 2027-04-30 (move queued on the ROADMAP) | `package.json`, `.github/workflows/ci.yml`, `.github/workflows/pages.yml` | nodejs.org/en/about/previous-releases; raw.githubusercontent.com/nodejs/Release/main/schedule.json | 2026-12-29 |
| **GitHub Pages** | `pages.yml` builds with `npm run build:site` and publishes with `actions/upload-pages-artifact@v5` and `actions/deploy-pages@v5`. The artifact (which, since v4, leaves out dotfiles) is the `_site/` folder holding `site/index.html` and `site/demo-report.json` | `.github/workflows/pages.yml`, `package.json` (`build:site`) | docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages; github.com/actions/deploy-pages/releases | 2026-12-29 |
| **Cronsole Registry v1** | `registry/` holds templates, a pack bundle and an `index.json` with each file's sha256, in the shape of Cronsole's `backend/src/catalog/schema.ts` (`schemaVersion` and `registryVersion` `1.0`; template ids, targets and 5-field cron as validated there). Gallery links are `https://cronsole.ai-automation-tools.dev/#/t/<id>` and `#/collection/<pack>`. Cronsole runs a `commandTemplate` without a shell, so both templates name `bash -c`. The gallery reads the suite's catalog from `https://nhi-toolkit.ai-automation-tools.dev/registry/` | `scripts/build-registry.ts`, `registry/`, `.github/workflows/publish-registry.yml`, `.github/workflows/registry-drift.yml` | github.com/ai-automation-tools/cronsole (`backend/src/catalog/schema.ts`, `docs/install/guides/Registry_Publishing_Guide.md`); cronsole.ai-automation-tools.dev (page source, for the catalogs it reads) | 2026-12-29 |
| **Pinned GitHub Actions** | `actions/checkout@v7`, `actions/setup-node@v7`, `actions/upload-pages-artifact@v5`, `actions/deploy-pages@v5` (all on the Node 24 runtime) | `.github/workflows/ci.yml`, `.github/workflows/pages.yml`, `.github/workflows/publish-registry.yml`, `.github/workflows/registry-drift.yml` | github.com/actions/setup-node/releases; github.com/actions/upload-pages-artifact/releases | 2026-12-29 |
| **npm registry** | Published as `@nhi-toolkit/ghost-grant`; `npm install --global @nhi-toolkit/ghost-grant` puts `ghostgrant` on the path | `package.json`, `README.md`, `skills/ghost-grant/SKILL.md` | `npm view @nhi-toolkit/ghost-grant` | 2026-12-29 |
| **Agent Skills (`SKILL.md`)** | Frontmatter `name` (lowercase and hyphens, up to 64 characters, matching the folder) and `description` (up to 1024 characters) | `skills/ghost-grant/SKILL.md` | agentskills.io/specification; code.claude.com/docs/en/skills | 2026-12-29 |

## Libraries and language

| Upstream | What the code assumes | Code | Check at | Last checked |
|:---|:---|:---|:---|:---|
| **yaml** (`^2.9.1`) | Parses the user's YAML manifest of credentials | `src/manifest.ts`, `package.json` | github.com/eemeli/yaml/releases | 2026-12-29 |
| **TypeScript** (`~6.0`, dev) | Pinned to `~6.0` because `typescript-eslint` does not support 7.x yet. `erasableSyntaxOnly` and `rewriteRelativeImportExtensions` are on. The demo page compiles with its own `site/tsconfig.json` | `package.json`, `tsconfig.json`, `tsconfig.build.json`, `site/tsconfig.json` | devblogs.microsoft.com/typescript; github.com/typescript-eslint/typescript-eslint/releases (supported TypeScript range) | 2026-12-29 |
| **ESLint 10 and typescript-eslint** (dev) | Flat config, `@eslint/js` recommended and `typescript-eslint` recommended | `eslint.config.js`, `package.json` | eslint.org/blog; typescript-eslint.io/blog | 2026-12-29 |

Flag breaking majors, EOL runtimes, and security advisories only. Routine bumps are
Dependabot's job.
