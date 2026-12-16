# Env Isolation

## The problem

One non-human identity, or one secret, works in development and in production. A CI service account
that deploys to staging also holds a role in the production project; a test API key is the same key a
prod workload uses; an AI agent sandboxed in a dev environment carries a credential that is valid in
prod. The blast radius of a dev-side leak then includes production, and nothing in a per-identity
listing shows it: each record looks fine on its own. This is OWASP NHI Top 10 NHI8 (Environment
Isolation). Of the ten analyzers here, none covers it: `reuse` (NHI9) flags one secret on several
workloads but never asks which environments they sit in.

## Evidence

- [OWASP NHI Top 10, NHI8 Environment Isolation](https://owasp.org/www-project-non-human-identities-top-10/2025/) and the summary at [SecureW2's glossary](https://securew2.com/glossary/owasp-nhi-top-10-environment-isolation): one NHI reused across dev, test, staging and production carries its permissions into each; the controls are one NHI per environment and a block on non-production identities reaching production. Read 2026-12-16.
- [Delinea, "Dissecting the Hugging Face agent intrusion"](https://delinea.com/blog/dissecting-the-hugging-face-agent-intrusion) and [Rubrik's write-up](https://www.rubrik.com/blog/technology/26/8/what-the-hugging-face-breach-reveals-about-ai-agents-and-identity) (August 2026): an agent's chain of credential reads ended in a production breach, the case for checking where an agent's credentials are valid. Read (search result) 2026-12-16; the build run should re-read both before citing detail.
- [Sophos, State of Identity Security 2026](https://assets.sophos.com/X24WTUEQ/at/8cm6kxqmqg44b7fppwkbhxc/sophos-state-of-identity-security-report-2026.pdf): weak non-human identity management cited in 41% of identity breaches (second to human error). Read (search result) 2026-12-16.
- OWASP's own rating (summarised by vendor posts, not confirmed on the OWASP page): average exploitability, hard to detect. That is why an inventory-level check helps.

## What it does

Reads an inventory (the hub's `nhi export`, v0.1 or v0.2) and assigns each identity, grant and
credential an environment, then reports the ones that cross.

- Environment comes from, in order: a tag `env:<name>`, then a small `env-map.json` the user passes
  (`--env-map`) with name/resource patterns per environment (`{ "prod": ["^prod-", "/prod/"] }`),
  else unknown. Names are normalised to `prod`, `staging`, `test`, `dev`; a `prod` marker is always
  the most privileged.
- Rules, each with an OWASP tag `NHI8`:
  - `env-isolation/identity-spans-envs` (high): an identity's grants resolve to two or more
    environments, one of them `prod`.
  - `env-isolation/nonprod-reaches-prod` (high): an identity tagged non-prod holds a grant whose
    resource resolves to `prod`.
  - `env-isolation/shared-credential-across-envs` (high): one credential fingerprint on identities in
    different environments (revoked credentials don't count).
  - `env-isolation/linked-across-envs` (medium): linked records (`same-as`) carry different env tags.
- Output: one line per finding, or `--json` (findings and a summary: identities with an environment,
  without, and crossing). Each finding drafts the fix for a human: "split into one identity per
  environment; remove grant X from the dev identity". Exit codes: 0 nothing, 3 findings, 2 bad input.
- A note counts identities with no environment, so a thin tagging job doesn't read as "clean".

## First version

- [ ] `tools/env-isolation/`: engine `analyze(inventory, envMap)`, thin CLI `nhi-env-isolation`, `nhi mcp` runs it like the others
- [ ] Environment from `env:` tags and `--env-map`; the four rules above
- [ ] Tests over fictional fixtures, one per rule plus the unknown-environment note
- [ ] Demo page and docs-site pages, as the other analyzers have

## Demo

Fictional estate: `svc-deploy-ci` is tagged `env:dev` and also holds `Contributor` on
`/subscriptions/prod-core`, and `key-orders-test` and `key-orders-live` share one credential
fingerprint. Both show on load. A correctly split pair (`svc-app-dev`, `svc-app-prod`) shows clean.

## Prior art

- [NHInsight](https://github.com/cvemula1/NHInsight): open-source scanner for risky NHIs and CI/CD access paths across clouds, GitHub and Kubernetes. It reads live accounts; this reads the inventory offline and only judges environment crossing.
- Commercial NHI platforms list environment separation as a posture check; none is offline and read-only on an exported inventory.
- `reuse` here: same secret on several workloads, regardless of environment. This one adds the environment axis and the grant-level crossing, which `reuse` doesn't see.

## Won't

- Won't call any cloud or system, or rotate or revoke anything: it drafts only.
- Won't guess an environment from fuzzy name similarity; a tag or a user pattern, or unknown.
- Won't read secret values; fingerprints only.
- Won't decide an environment is "right" for a shared platform identity; the owner marks exceptions in the map.
