# Releasing to npm

Moved verbatim from `AGENTS.md` (2026-12-16). Back to the [docs index](README.md).

**Releases go to npm as `@nhi-toolkit/*`** (one package per workspace, each versioned on its own;
a dependency range like `^0.1.0` takes patch releases). Bump the versions that changed, then `npm run build`, `npm run build:npm` (stages the hub and analyzers as compiled JS in
`npm-dist/`) and `npm stage publish npm-dist/<name>` for each; core publishes from
`packages/core/dist` (`npm run build -w packages/core`). The owner approves the staged versions on
npmjs.com with 2FA; never publish without that ask. Rebuild `npm-dist/` after any README edit,
since npm shows the README the package was built with.
