# Rotation Gap

## The problem

A vendor or platform says it was breached and to rotate. The IAM or platform engineer rotates what
they remember, and one service token or "unused" service account stays valid, or a new secret is
added and the old one is never removed. Nothing says which secrets in scope still predate the
incident. An age limit doesn't answer it: a secret issued the day before the breach is young and
exposed. OWASP NHI2 (Secret Leakage) and NHI7 (Long-Lived Secrets).

## Evidence

- [Cloudflare, Thanksgiving 2023 security incident](https://blog.cloudflare.com/thanksgiving-2023-security-incident/) (2024-02-01): one service token and three service accounts, out of thousands, were not rotated after the Okta compromise, partly because they were believed unused; an attacker got in with them. Read 2026-12-30.
- [NHI Mgmt Group, Zeabur's second breach](https://nhimg.org/zeabur-second-breach-2026-unrotated-admin-tokens) (incident 2026-10-19): long-lived admin tokens with no expiry were missed by the rotation that followed the August 2026 breach. Read 2026-12-30.
- [Apify, security incident of November 2026](https://blog.apify.com/apify-security-incident-november-2026/) (2026-12-14): copied customer tokens would have stayed valid until rotated; a second rotation pass was needed after deeper log review. Read 2026-12-30.
- [rotor on GitHub](https://github.com/jhammant/rotor) (created 2026-11-25): written to clean up after a platform breach, where one key has more copies than its owner remembers. Read 2026-12-30.
- [GitLab forum, "Script to return all GitLab secrets"](https://forum.gitlab.com/t/script-to-return-all-gitlab-secrets/80165) (2023-01-16): after the CircleCI breach, a user asks how to list everything that would need rotating. Read 2026-12-30.

## What it does

Offline and read-only, over one inventory document (usually `nhi export`), read through
`@nhi-toolkit/core`.

```
nhi-rotation-gap <inventory.json> --since <time> [--platform <p>] [--instance <i>] [--tag <t>] [--json]
```

- `--since` is when the exposure is considered over (ISO date or date-time). A secret issued before
  it (`rotatedAt`, else `createdAt`) may be in an attacker's hands.
- The scope flags narrow to what the incident touched. With none, everything is in scope.
- It judges secrets on every identity, disabled ones too, that are neither revoked nor expired.
  A vault rotation policy is not an exemption: the recorded date decides.

| Rule | Severity | When |
|:---|:---|:---|
| `rotation-gap/not-rotated` | high; critical if the identity holds an admin grant | Issued before `--since`, with no newer secret of the same type on the identity |
| `rotation-gap/old-still-live` | high; critical if admin | Issued before `--since`, beside a newer same-type secret issued after it: the rotation is half done |
| `rotation-gap/unknown-date` | medium | Neither `rotatedAt` nor `createdAt`, so it can't be called rotated |

Evidence names the credential id, its issue date and last use (saying "no recorded use" is not
proof it is unused). Remediation drafts the step for a human: issue, deploy, verify, revoke.
The summary counts secrets in scope, rotated, not rotated and unknown, and names any source sync
in scope that is incomplete or older than `--since`, so a clean result can't rest on stale data.

Exit codes, as the other analyzers: 0 ran (with or without findings), 2 bad arguments or input.

## First version

- [ ] `tools/rotation-gap/`: engine, `nhi-rotation-gap` CLI, the three rules, `owaspNhi` set on each finding
- [ ] `--since`, `--platform`, `--instance`, `--tag`; a missing or unreadable `--since` exits 2
- [ ] Stale or partial sync notes
- [ ] Tests for each rule, the scope flags, and the boundary (issued exactly at `--since` counts as rotated)
- [ ] Static demo page, README and docs-site pages
- [ ] Not in the first version: `nhi mcp` (`run_analyzer` would need a time argument)

## Demo

A fictional company whose fictional CI vendor reports a breach. Most secrets were rotated the next
day. Shown on load: a deploy service account's old access key still live beside its new one, and an
admin API token with no recorded use that nobody rotated.

## Prior art

- `credential-age` here: a rolling age limit, leaves vault-managed secrets to the vault. This asks
  about one incident cutoff and counts every secret.
- GhostGrant here: probes a retired agent's known tokens to prove they are dead. This finds, from
  the whole inventory, what still has to be replaced, and probes nothing.
- [rotor](https://github.com/jhammant/rotor) performs rotations for secrets it finds by value on
  hosts and PaaS. This reads identity metadata only, holds no secret and changes nothing.
- [CircleCI Env Inspector](https://github.com/CircleCI-Public/CircleCI-Env-Inspector) lists secret
  names in one vendor. This spans every source in the inventory and checks dates.

## Won't

- Rotate, revoke or call any provider.
- Read or ask for secret values, or search files and logs for copies.
- Decide whether a secret was actually taken, or what the incident touched; the user sets the scope.
- Cover secrets the inventory has no record of.
