# AGENTS.md: Scope Drift Trimmer

Orders for work in `tools/scope-drift-trimmer/`. The suite root [`AGENTS.md`](../../AGENTS.md) holds
the shared stack, verify, standards, "done" and docs-site rules; this file adds what's this tool's own.

## What it is

An access-review tool for non-human identities. `sdt analyze` reads grants exported from Entra ID, AWS
IAM, GitHub or Okta (or a suite agent inventory), puts each grant next to the platform's own record of whether
it was used, grades that record, and raises findings with a draft remediation a human reviews and runs.
`sdt merge` combines suite inventories by identity id and analyzes the result; `--csv` writes a review sheet.
Full spec: `docs/product/spec.md`. Slice order: `docs/product/build-plan.md`. Work queue:
`docs/ROADMAP.md`.

## Evidence grading is the product

- A grant is `usageKnown: true` only when the platform records use of that grant (or of the identity
  as a whole) over the window. It is never inferred from silence, and no rule ever calls a
  `usageKnown: false` grant unused.
- `iam:PassRole`, AWS data-plane actions and GitHub App permissions are `usageKnown: false` and appear
  only in `usage-not-observable` findings. An Entra app that signed in inside the window gets its
  grants marked `usageKnown: false` with the reason in evidence, because Entra records use per app,
  not per permission.
- `src/merge.ts` takes a grant's `usageKnown` and window from one document, and any `usageKnown: false`
  wins. Merged grants always go back through the rules; never carry this tool's old findings over as they are.
- Evidence says what, which window, which source file. A finding without that is a bug.
- Every rule ships with a fixture that fires it and one that doesn't, and one fixture asserts no
  `usageKnown: false` grant is ever called unused.

## Rules

- **Input and output are the suite's agent inventory format, schema v0.1**, from `@nhi-toolkit/core`.
  Every read and write is validated against it. Identity ids are `<platform>:<native id>`. Findings use
  `ruleId` `scope-drift-trimmer/<rule>` and `producer` `{ name: "scope-drift-trimmer", version }`.
  Other producers' data passes through unchanged. Never add a field the schema doesn't allow; put
  extras in `x`.
- **ADR-001: one TypeScript core, file import first**
  (`docs/decisions/adr-001-typescript-core-file-import.md`). The CLI and the demo run identical rule
  code. Don't add a second language, Pyodide or a WASM build. The engine, rules, remediation templates
  and adapters take file contents as arguments; file reading lives in a separate Node-only module.
- **The AWS, Entra, GitHub and Okta mappers live in `packages/core/src/sources/`**, behind core's `Mapper`
  interface; the hub uses the same ones. Changing a mapper is suite work on the root roadmap. This tool
  registers them in `src/import.ts`, and every mapper passes the contract test in
  `tests/engine.test.ts`. The mappers' `SourceNotes` go in `x["scope-drift-trimmer"]`.
  GitHub is registered for App installations only (`githubInstallations`); a page of member tokens, SSO
  credentials or deploy keys (the hub's) is refused by name.
- **Drafts only.** Every `remediation` string starts with
  `DRAFT. A human reviews and runs this. Validate against the target environment first.`
  No code path sends a draft anywhere or runs it.
- **Zero network.** The CLI and the demo make no network calls after load, and a test proves it for
  each. `build-registry.ts --published` is the one build tool that reaches the network. `registry/`
  templates may run only the built CLI's `analyze` with `--out`/`--fail-on` parameters.
- **Input is hostile.** Parse JSON, never evaluate it. Empty inventories, malformed JSON, unknown
  schema versions and identities with no grants each get a fixture.
- Sample data is fictional: `example.com` owners, AWS's documentation account `123456789012`,
  made-up tenant and app GUIDs.

## Won't (this version)

Carried from the spec. If a roadmap item seems to need one of these, stop and flag it.

- **Applying any change.** Drafts only.
- **Live API calls.** File import keeps the tool free of credentials.
- **Holding or printing any secret.** Credentials appear as fingerprints only; adapters drop any field
  that looks like a secret value.
- **A paid tier, accounts or telemetry.**
- **Human identities and role mining.** NHIs only; this is not an IGA tool.
- **Narrowing AWS wildcards from last-accessed data alone.** Last-accessed data never includes
  data-plane actions, so it would break working roles.
- **GCP.** Its own recommender covers it.

## Docs site

The Scope Drift Trimmer group on the suite docs site. **A change needs a docs update** when it adds or
changes behaviour a user sees; fixes a bug the pages describe, work around or list as a limit; adds,
renames or removes a command, flag, exit code, rule, severity, importer, export file or export
command; changes what an importer records as used, unused or unknown; or changes the security model.
Refactors, tests and changes no user can notice need none.

| Page | Covers |
|:---|:---|
| `docs/index.html` | The suite intro: one card per page, grouped by tool |
| `docs/scope-drift-trimmer-analyze.html` | `sdt analyze` and `sdt merge` usage and flags, inputs, the access review CSV's columns, when a window ends, exit codes, the summary for the inventory, Entra, GitHub and Okta fixtures, the Cronsole template |
| `docs/scope-drift-trimmer-exports.html` | The AWS CLI, Entra ID, GitHub and Okta export commands, what each needs, `exported-at.json`, each platform's window |
| `docs/scope-drift-trimmer-rules.html` | The `usageKnown` rule, when a window ends, the four rules with severities and drafts, what the AWS, Entra, GitHub and Okta importers record |
