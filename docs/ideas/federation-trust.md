# Federation Trust

## The problem

A cloud role or app that CI/CD signs in to with OIDC holds no secret to rotate. Who may use it is
decided by its trust: an AWS role's trust policy, or an Entra app's federated identity credential.
A trust with no subject condition, a wildcard subject or an `"AWS": "*"` principal lets outsiders
take the role, and an attacker who has had the access once can loosen or add a trust so it outlives
the secret rotation. This is OWASP NHI Top 10 NHI6 (insecure cloud deployment configurations). No
analyzer here covers it, and the AWS mapper reads roles but drops their trust policies.

## Evidence

- [Chainguard, "wfx-loot"](https://www.chainguard.dev/unchained/wfx-loot-stolen-github-tokens-pushed-a-ci-secret-stealer-into-60-000-repositories-november-2026):
  a November 2026 CI secret stealer rewrites role trust policies and adds Azure federated
  credentials, built to survive rotation. Its indicators include `"Principal": {"AWS": "*"}`, and
  its advice is to audit cloud configuration as well as credentials. Read 2026-12-23.
- [OWASP NHI6, Insecure Cloud Deployment Configurations](https://owasp.org/www-project-non-human-identities-top-10/2025/6-insecure-cloud-deployment-configurations/):
  names misconfigured AWS OIDC trust relationships as an example attack, and says to restrict trust
  relationships. Read 2026-12-23.
- [Checkmarx KICS pull request 8023](https://github.com/Checkmarx/kics/pull/8023) and a
  [practitioner's account](https://dev.to/haitmg/i-audit-aws-accounts-8-out-of-10-have-this-github-actions-backdoor-4g9k):
  scanners are still adding checks for a missing `sub` condition, and practitioners still report
  finding it (the second is one author's anecdote). Read (search result) 2026-12-23.

## What it does

Reads an inventory (`nhi export`) and judges each identity's recorded trusts. A severity goes up to
critical when the identity holds an admin grant.

| Rule (all `NHI6`) | Severity | When |
|:---|:---|:---|
| `federation-trust/any-principal` | high | The trust allows any AWS principal, with no condition narrowing it |
| `federation-trust/no-subject` | high | An OIDC trust with no subject condition |
| `federation-trust/wildcard-subject` | high | The subject pattern matches any repository of an owner, or any owner |
| `federation-trust/any-ref` | medium | One repository, but any branch, tag or pull request |
| `federation-trust/pull-request` | medium | A `pull_request` subject on an identity with write or admin access |

- Output: one line per finding, or `--json` (findings, notes, summary). Each finding drafts the
  narrower subject for a human to apply. Exit codes: 0 nothing, 3 findings, 2 bad input.
- A note says how many federated identities have no trust detail recorded, so an old export or an
  unread source doesn't look clean.

## First version

- [ ] Core's AWS mapper records each role's web-identity and any-principal trusts, and the Entra
      mapper each federated credential's issuer and subject. Prefer identity tags (as
      `interactive-use:<date>` does) over changing the published schema
- [ ] `tools/federation-trust/`: engine `analyze(inventory)`, CLI `nhi-federation-trust`, run by
      `nhi mcp` like the others
- [ ] The five rules above, GitHub Actions subjects first; any other issuer gets `no-subject` and
      a bare `*` only
- [ ] Tests over fictional fixtures, one per rule plus the no-detail note
- [ ] Demo page and docs-site pages, as the other analyzers have

## Demo

A fictional estate: role `deploy-prod` (admin) trusts GitHub Actions with subject
`repo:example-org/*`, role `report-upload` has an audience condition and no subject, and both show
on load. A role pinned to `repo:example-org/site:environment:production` shows clean.

## Prior art

- [KICS](https://github.com/Checkmarx/kics) and similar IaC scanners check Terraform before deploy.
  This reads what is deployed, so it sees a trust changed by hand or by an attacker.
- [TrustGraph](https://github.com/karkiram05/trustgraph) joins GitHub workflow files with AWS trust
  policies. This reads no workflow code, covers Entra too, and ranks by what the identity can do.
- Live cloud scanners need credentials. This reads an exported inventory, offline.
- `prefer-federated` here says to move to federation; this checks the federation once it exists.

## Won't

- Won't call a cloud or change a trust: it drafts only.
- Won't parse workflow files or Terraform.
- Won't simulate full IAM policy evaluation; a condition it can't read is reported in a note.
- Won't read Google Cloud workload identity pools in the first version: no connector reads them.
