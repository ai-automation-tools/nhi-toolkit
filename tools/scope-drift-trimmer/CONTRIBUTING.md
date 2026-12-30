# Contributing to Scope Drift Trimmer

Fixes, rules and importers are welcome. For anything bigger than a fix, open an
[issue](https://github.com/ai-automation-tools/nhi-toolkit/issues) first: the spec has a
[list of things this tool won't do](docs/product/spec.md#explicitly-out-of-scope-wont-this-version), and a PR for one of those won't merge.
Security reports go through [SECURITY.md](SECURITY.md), not an issue.

## Run the tests

You need Node 22.18 or newer and npm. Install from the root of the `nhi-toolkit` clone, never from
this folder:

```bash
npm ci
npm test -w tools/scope-drift-trimmer
npm run lint -w tools/scope-drift-trimmer
npm run build -w tools/scope-drift-trimmer
```

To run one test file, from this folder: `node --test tests/rules.test.ts`.

Before you open a PR, run `npm run lint`, `npm test` and `npm run build` at the clone's root. They
cover every tool, and CI runs the same three on Ubuntu and Windows.

## Three rules every change follows

- **Never call unrecorded use "unused".** A grant is `usageKnown: true` only when the platform records
  its use over a stated window. When it doesn't, the grant is `usageKnown: false`, and the only
  usage finding it may get is `usage-not-observable`.
- **Drafts only, and no network.** Nothing in `src/` or `site/` applies a change or opens a connection.
  Only `src/cli.ts` and `src/io.ts` may import a Node built-in, because the browser demo runs the rest.
- **Fixtures are fictional.** Use `example.com` owners, AWS's documentation account `123456789012` and
  made-up GUIDs. Never commit a real export, even an edited one, or a value shaped like a real key.

## Add a rule

1. Write the rule in [`src/rules.ts`](src/rules.ts) as a function that takes an identity and the rule
   context and returns `RuleFinding`s built with `finding()`. Call it from `runRules()`.
2. Judge use only through `judgeable()`. List the grants the finding is about in `grantIds`, and the
   ones it calls unused in `unusedGrantIds`; leave that empty if it calls none unused.
3. Start the evidence with `Source: <file>.`, then name the data and the `Window:`. If the rule reads no
   usage, say so there. Pass every value from the input through `clean()`.
4. If the fix is a change to a grant, build the draft in [`src/remediation.ts`](src/remediation.ts) with
   `draftRemoval()` or `draftNarrowing()`, which add the `DRAFT.` line.
5. Add two fixtures, `tests/fixtures/rules/<rule>.fires.json` and `<rule>.quiet.json`, and add the
   rule's name to `RULES` in [`tests/rules.test.ts`](tests/rules.test.ts). That runs both fixtures, and
   checks that neither has a `usageKnown: false` grant called unused.
6. If the rule fires on `tests/fixtures/estate.inventory.json`, add the finding to that file's expected
   list in the same test.

## Add an adapter

An adapter turns one platform's export files into inventory identities. It is a `Mapper`
([`packages/core/src/mapper.ts`](../../packages/core/src/mapper.ts)), and it lives in
[`packages/core/src/sources/`](../../packages/core/src/sources/) because the hub reads the same files.

1. **The mapper goes in core, in its own PR.** `accepts()` says whether a parsed file is one it reads, and
   `parse()` returns identities with `<platform>:<native id>` ids that stay the same on every run. Drop
   secret values; keep only key ids and dates. Link the vendor page for each response shape in a comment.
2. **Register it here.** Add it to `EXPORT_ADAPTERS` in [`src/import.ts`](src/import.ts), and name the
   platform in the error for a file no adapter reads.
3. **Add fixtures** in `tests/fixtures/<platform>/`, built from the documented response shapes. If the
   export doesn't record when it was taken, add an `exported-at.json`, or windows end at the run's time.
4. **Add it to the contract test**: a row in `ADAPTERS` in [`tests/engine.test.ts`](tests/engine.test.ts).
   It checks schema-valid output, stable ids, the id format and that the adapter accepts each fixture.
5. **Test what it records** in [`tests/import.test.ts`](tests/import.test.ts): a used grant, an unused one
   and one whose use is unknown, where the platform has them; that no `usageKnown: false` grant is
   called unused; and that no secret reaches the output.
6. **Say why use is unknown** in `whyNotJudged()` in `src/rules.ts`, and add a draft template to
   `src/remediation.ts`. Without one, the draft is a generic console instruction.
7. **Add a row** to [`docs/UPSTREAMS.md`](docs/UPSTREAMS.md) for the format and where to check it.

## Open the PR

- Branch from `main`. Write commit messages as plain imperative sentences ("Add the unused-grant rule").
- Add a line to [`docs/CHANGELOG.md`](docs/CHANGELOG.md) under *Unreleased*, and fix any doc the change
  made untrue.
- A new runtime dependency needs a line in the PR saying why.
- The [user docs](https://nhi-toolkit.ai-automation-tools.dev/docs/) live in a private repo. If your change
  affects what a user sees, say what the pages should now say in the PR, and a maintainer updates them.
