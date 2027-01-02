// Stages the hub and every analyzer for npm in npm-dist/<name>/: the workspace's compiled dist/,
// its README, the licence, and a package.json whose exports point at the JS (the workspace's own
// point at src/*.ts, which Node won't type-strip inside node_modules). Run after `npm run build`;
// then `npm stage publish npm-dist/<name>` for each. @nhi-toolkit/core builds itself (packages/core).
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "npm-dist");
const WORKSPACES = ["packages/hub", ...["credential-age", "drift", "env-isolation", "federation-trust", "ghost-grant", "human-use", "orphan-owner", "prefer-federated", "reuse", "scope-drift-trimmer", "third-party-app", "unvaulted-privileged"].map((t) => `tools/${t}`)];

const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
rmSync(out, { recursive: true, force: true });

for (const ws of WORKSPACES) {
  const dir = join(root, ws);
  const src = json(join(dir, "package.json"));
  const short = String(src.name).replace(/^@nhi-toolkit\//, "");
  if (!existsSync(join(dir, "dist"))) throw new Error(`${ws}: no dist/, run npm run build first`);
  // tsconfig.build.json's rootDir decides where src/x.ts lands: dist/x.js, or dist/src/x.js.
  const nested = json(join(dir, "tsconfig.build.json")).compilerOptions?.rootDir === ".";
  const compiled = (path: string) => path.replace(/^\.\/src\//, nested ? "./dist/src/" : "./dist/").replace(/\.ts$/, ".js");
  const exportsMap = src.exports && Object.fromEntries(Object.entries(src.exports as Record<string, string>).map(([key, path]) => {
    const js = compiled(path);
    const dts = js.replace(/\.js$/, ".d.ts");
    return [key, existsSync(join(dir, dts)) ? { types: dts, default: js } : js];
  }));

  const pkgDir = join(out, short);
  mkdirSync(pkgDir, { recursive: true });
  cpSync(join(dir, "dist"), join(pkgDir, "dist"), { recursive: true });
  if (existsSync(join(dir, "README.md"))) cpSync(join(dir, "README.md"), join(pkgDir, "README.md"));
  cpSync(join(root, "LICENSE"), join(pkgDir, "LICENSE"));
  const pkg = {
    name: src.name,
    version: src.version,
    description: src.description,
    type: "module",
    license: src.license,
    author: src.author,
    repository: { type: "git", url: "git+https://github.com/ai-automation-tools/nhi-toolkit.git", directory: ws },
    homepage: "https://nhi-toolkit.ai-automation-tools.dev/",
    keywords: src.keywords ?? ["nhi", "non-human-identity", "owasp-nhi"],
    bin: src.bin,
    ...(exportsMap ? { exports: exportsMap } : {}),
    dependencies: src.dependencies,
    engines: src.engines,
    publishConfig: { access: "public" },
  };
  writeFileSync(join(pkgDir, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
  console.log(`${pkg.name}@${pkg.version} -> npm-dist/${short}`);
}
