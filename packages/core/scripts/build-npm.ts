// Builds the npm package into dist/: compiled JS and type declarations for src/, both schemas,
// the README and the licence, and a package.json whose exports point at the JS. The workspace
// keeps importing src/*.ts directly (Node type stripping); only `npm publish dist` uses this.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "dist");
rmSync(out, { recursive: true, force: true });

const tsc = join(root, "..", "..", "node_modules", "typescript", "bin", "tsc");
execFileSync(process.execPath, [tsc, "-p", join(root, "tsconfig.build.json"), "--outDir", out, "--declaration"], { stdio: "inherit" });

mkdirSync(join(out, "schema"), { recursive: true });
for (const f of ["agent-inventory.schema.json", "agent-inventory-v0.2.schema.json"]) copyFileSync(join(root, "schema", f), join(out, "schema", f));
copyFileSync(join(root, "README.md"), join(out, "README.md"));
copyFileSync(join(root, "..", "..", "LICENSE"), join(out, "LICENSE"));

const src = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const pkg = {
  name: src.name,
  version: src.version,
  description: src.description,
  type: "module",
  license: src.license,
  author: src.author,
  repository: { type: "git", url: "git+https://github.com/ai-automation-tools/nhi-toolkit.git", directory: "packages/core" },
  homepage: "https://nhi-toolkit.ai-automation-tools.dev/",
  keywords: ["nhi", "non-human-identity", "identity", "inventory", "json-schema", "owasp-nhi"],
  exports: {
    ".": { types: "./src/index.d.ts", default: "./src/index.js" },
    "./schema.json": "./schema/agent-inventory.schema.json",
    "./schema-v0.2.json": "./schema/agent-inventory-v0.2.schema.json",
  },
  engines: src.engines,
  sideEffects: false,
  publishConfig: { access: "public" },
};
writeFileSync(join(out, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
console.log(`built ${pkg.name}@${pkg.version} in dist/; publish with: npm publish packages/core/dist`);
