# Open questions

Decisions a roadmap run needs from Mike. Fill in `- Answer:` and the next run applies it.

## Open

### How should check --live recompute a manifest credential's salted hash?
- Asked: 2026-12-15 by ghost-grant-roadmap
- Context: The roadmap item *Pair live tokens by fingerprint* wants `check --live` to match a stdin token to a credential by its salted hash as well as its prefix, so a token that starts with two credentials' prefixes (`ghp_` and `ghp_A1`) can't be sent for the wrong one. But the README, the skill, the docs site and the published 0.1.x all say `hash` is "a salted SHA-256 of the secret that you compute yourself; GhostGrant checks only the format", so GhostGrant knows neither the salt nor the construction. Options: (a) define it: `hash` is `sha256:` plus the hex SHA-256 of the salt followed by the token, the salt read from a `GHOSTGRANT_SALT` environment variable; when it's set, `check --live` sends a token only to the credential whose hash it reproduces, and when it isn't (or no hash matches, as for manifests made the old way), pairing stays prefix-only as today, so nothing published breaks; the docs site's manifest and checks pages document the construction and a one-line way to compute it. (b) Leave pairing prefix-only and drop the item; the docs already tell users to make prefixes long enough to tell credentials apart. Recommendation: (a), with the fallback.
- Answer:

## Answered

### Should Slack's `token_expired` count as dead?
- Asked: 2026-11-03 by ghost-grant-roadmap
- Context: Slice 2 lists exactly three dead errors (`invalid_auth`, `token_revoked`, `account_inactive`) and says anything else is unknown, so a rotated token Slack calls `token_expired` reports `unknown`. That's safe, because unknown is never clean, but a credential that has properly expired will never let its report come back clean. Options: (a) leave it unknown, or (b) add `token_expired` to `SLACK_DEAD` in `src/adapters.ts`, a one-word change with one test. Recommendation: (b). Slack only returns `token_expired` when it refuses the token.
- Answer: (b) Count it as dead. Add `token_expired` to `SLACK_DEAD` in `src/adapters.ts`, with one test. (Mike, 2026-11-16)
- Applied: 2026-11-17 by ghost-grant-upstream
