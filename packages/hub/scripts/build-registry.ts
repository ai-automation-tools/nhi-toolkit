// Builds the hub's Cronsole template catalog (Registry v1) into registry/, plus registry/connectors.json
// (the homepage's sources grid, from src/catalog.ts). publish-registry.yml mirrors it
// into the private nhi-toolkit-site repo, merged with the suite's other catalogs, which serves it at
// HOSTED, where the Cronsole gallery
// (https://cronsole.ai-automation-tools.dev/) reads it. Modelled on tools/ghost-grant/scripts/build-registry.ts.
//
//   registry/templates/<id>.json   one template per file
//   registry/packs/<id>.json       an importable bundle
//   registry/index.json            every template and pack with the sha256 of its exact bytes
//
// Deterministic and LF (no timestamps): Cronsole verifies each file's sha256 over its bytes. Edit the
// templates HERE, never the output. Also fails when the README stops linking a template, or a
// template's command changed without its version moving (a user who imported it compares versions).
//
//   node scripts/build-registry.ts              write registry/
//   node scripts/build-registry.ts --check      exit 1 if registry/ or a README link is stale
//   node scripts/build-registry.ts --published  exit 1 if the hosted copy differs (network; CI only)
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { catalogJson } from "../src/catalog.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const OUT = join(ROOT, "registry");
export const HOSTED = "https://nhi-toolkit.ai-automation-tools.dev/registry/";
export const GALLERY = "https://cronsole.ai-automation-tools.dev/";

export type Template = {
  schemaVersion: "1.0";
  id: string;
  name: string;
  description: string;
  runtime: string;
  os: string;
  category: string;
  tags: string[];
  icon: string;
  trigger: { kind: "schedule"; cron: string };
  commandTemplate: string;
  parameters: { key: string; label: string; type: string; default?: string; required: boolean; help: string }[];
  compatibleTargets: string[];
  execution: { timeoutSec: number; retries: number };
  author: string;
  version: string;
};

const REPO_PATH = {
  key: "repoPath", label: "nhi-toolkit clone", type: "path", required: true,
  help: "Absolute path to your clone of ai-automation-tools/nhi-toolkit, with `npm install` and `npm run build` run at its root.",
};
const HOME_DIR = {
  key: "homeDir", label: "NHI home", type: "path", required: true,
  help: "Absolute path to the NHI_HOME holding config.json and the snapshots (by default the .nhi folder in your home folder). Every run must see the same one.",
};
const INSTANCE = {
  key: "instance", label: "Source", type: "string", required: true,
  help: "The source as <connector>:<name>, for example entra:contoso, with its settings in NHI_HOME/config.json.",
};

// bash names the shell because each command sets NHI_HOME (and the drift one redirects) and Cronsole runs a
// template without a shell. No `$` anywhere: on a crontab target the line also passes through sh.
export const TEMPLATES: Template[] = [
  {
    schemaVersion: "1.0",
    id: "nhi-hub-sync",
    name: "NHI Toolkit: Daily Live Sync",
    description:
      "Runs `nhi sync <source>` once a day: a read-only live pull of one source (Entra ID, Okta, AWS, Google Cloud, "
      + "GitHub, Safeguard, CyberArk or SailPoint ISC) into a new local snapshot, keeping the last 30. Its settings and "
      + "credential references (env: or cmd:) come from NHI_HOME/config.json; in Cronsole set each referenced variable "
      + "as a task secret. Nothing is written unless the whole snapshot is good, and it exits 2 when the pull failed, "
      + "so notify on failure. Needs bash, Node 22.18 or newer, and a clone of nhi-toolkit with `npm install` and "
      + "`npm run build` run at its root.",
    runtime: "bash",
    os: "cross-platform",
    category: "monitoring",
    tags: ["nhi", "inventory", "sync", "identity"],
    icon: "RefreshCw",
    trigger: { kind: "schedule", cron: "15 5 * * *" },
    commandTemplate: "bash -c \"NHI_HOME='{{homeDir}}' node '{{repoPath}}/packages/hub/dist/cli.js' sync '{{instance}}'\"",
    parameters: [REPO_PATH, HOME_DIR, INSTANCE],
    compatibleTargets: ["cronsole-native", "linux", "macos"],
    execution: { timeoutSec: 900, retries: 0 },
    author: "ai-automation-tools",
    version: "0.1.0",
  },
  {
    schemaVersion: "1.0",
    id: "nhi-hub-drift",
    name: "NHI Toolkit: Weekly Access Drift",
    description:
      "Writes `nhi diff <source> --drift --json` to a file once a week: the access one source gained between its "
      + "newest two snapshots (grants added or raised to write or admin, a new identity already holding admin, a new "
      + "secret). It reads local snapshots only: no source call, no credential. It exits 3 when there is drift and 2 "
      + "when the source has fewer than two snapshots, so notify on failure. Pair it with the daily sync. Needs bash, "
      + "Node 22.18 or newer, and a clone of nhi-toolkit with `npm install` and `npm run build` run at its root.",
    runtime: "bash",
    os: "cross-platform",
    category: "monitoring",
    tags: ["nhi", "inventory", "drift", "report"],
    icon: "TrendingUp",
    trigger: { kind: "schedule", cron: "0 7 * * 1" },
    commandTemplate:
      "bash -c \"NHI_HOME='{{homeDir}}' node '{{repoPath}}/packages/hub/dist/cli.js' diff '{{instance}}' --drift --json > '{{outputFile}}'\"",
    parameters: [
      REPO_PATH, HOME_DIR, INSTANCE,
      { key: "outputFile", label: "Report file", type: "path", required: true, help: "Where the JSON goes, overwritten each run: the drift analyzer's findings and summary." },
    ],
    compatibleTargets: ["cronsole-native", "linux", "macos"],
    execution: { timeoutSec: 120, retries: 0 },
    author: "ai-automation-tools",
    version: "0.1.0",
  },
];

const PACKS = [
  {
    id: "nhi-hub",
    name: "NHI Toolkit: Inventory and Drift",
    description: "Syncs one source into the hub daily and reports the access it gained each week.",
    templateIds: ["nhi-hub-sync", "nhi-hub-drift"],
  },
];

// Mirrors cronsole backend/src/catalog/schema.ts (Registry v1).
const TARGETS = new Set(["windows", "cronsole-native", "macos", "linux", "claude-code", "chatgpt", "gemini"]);
// These commands run on other people's machines. The only shapes allowed are the built hub CLI in the
// user's clone running a read-only `sync` of one source or `diff --drift --json` into a file, each value a
// parameter. Nothing that serves, exports or deletes.
const COMMAND_SHAPE =
  /^bash -c "NHI_HOME='\{\{homeDir\}\}' node '\{\{repoPath\}\}\/packages\/hub\/dist\/cli\.js' (sync '\{\{instance\}\}'|diff '\{\{instance\}\}' --drift --json > '\{\{outputFile\}\}')"$/;

export function validate(t: Template): string[] {
  const errs: string[] = [];
  const req = (ok: unknown, msg: string) => { if (!ok) errs.push(`${t.id}: ${msg}`); };
  req(/^nhi-hub(-[a-z0-9]+)+$/.test(t.id), "id must match nhi-hub-<name> so it can't collide with Cronsole ids");
  req(t.schemaVersion === "1.0" && t.name, "schemaVersion 1.0 and a name are required");
  req(t.trigger?.kind === "schedule" && t.trigger.cron.split(" ").length === 5, "trigger must be a 5-field schedule");
  req(t.compatibleTargets.length && t.compatibleTargets.every((x) => TARGETS.has(x)), "bad compatibleTargets");
  const keys = t.parameters.map((p) => p.key);
  const used = [...t.commandTemplate.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);
  req(used.every((k) => keys.includes(k)), `placeholders without parameters: ${used.filter((k) => !keys.includes(k))}`);
  req(keys.every((k) => used.includes(k)), `parameters the command never uses: ${keys.filter((k) => !used.includes(k))}`);
  // An empty parameter would turn the command into a usage error.
  req(t.parameters.every((p) => p.required && p.default === undefined), "every parameter must be required, with no default");
  req(COMMAND_SHAPE.test(t.commandTemplate), "commandTemplate must be the built hub CLI's `sync` or `diff --drift --json`, as COMMAND_SHAPE allows");
  return errs;
}

const dump = (obj: unknown) => `${JSON.stringify(obj, null, 2)}\n`;
const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");

/** Every registry file's path (relative to registry/) and exact bytes. Throws when a template is invalid. */
export function build(): Map<string, string> {
  const errs = TEMPLATES.flatMap(validate);
  const ids = new Set(TEMPLATES.map((t) => t.id));
  for (const p of PACKS) for (const id of p.templateIds) if (!ids.has(id)) errs.push(`pack ${p.id}: unknown template ${id}`);
  const readme = readFileSync(join(ROOT, "README.md"), "utf8");
  for (const id of ids) if (!readme.includes(`${GALLERY}#/t/${id}`)) errs.push(`README.md does not link ${GALLERY}#/t/${id}`);
  // The committed output is the last published version of each template.
  for (const t of TEMPLATES) {
    const file = join(OUT, "templates", `${t.id}.json`);
    if (!existsSync(file)) continue;
    const prev = JSON.parse(readFileSync(file, "utf8")) as Template;
    if (prev.commandTemplate !== t.commandTemplate && prev.version === t.version) {
      errs.push(`${t.id}: commandTemplate changed but version is still ${t.version}; bump it`);
    }
  }
  if (errs.length) throw new Error(`Registry validation failed:\n  ${errs.join("\n  ")}`);

  const files = new Map<string, string>();
  const templates = [...TEMPLATES].sort((a, b) => a.id.localeCompare(b.id)).map((t) => {
    const path = `templates/${t.id}.json`;
    const body = dump(t);
    files.set(path, body);
    const { id, name, description, category, tags, runtime, os, compatibleTargets } = t;
    return { id, name, description, category, tags, runtime, os, compatibleTargets, path, sha256: sha(body) };
  });
  const packs = PACKS.map(({ templateIds, ...meta }) => {
    const path = `packs/${meta.id}.json`;
    const body = dump({ cronsoleCatalogVersion: "1.0", pack: meta, templates: templateIds.map((id) => TEMPLATES.find((t) => t.id === id)) });
    files.set(path, body);
    return { ...meta, templateIds, path, sha256: sha(body) };
  });
  files.set("index.json", dump({ registryVersion: "1.0", templates, packs }));
  files.set("connectors.json", catalogJson());
  return files;
}

/** Paths in registry/ that are missing, differ from what build() writes, or shouldn't be there. */
export function stale(files: Map<string, string>): string[] {
  const walk = (dir: string): string[] =>
    !existsSync(dir) ? [] : readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(dir, e.name)) : [relative(OUT, join(dir, e.name)).split("\\").join("/")]);
  const changed = [...files].filter(([p, b]) => !existsSync(join(OUT, p)) || readFileSync(join(OUT, p), "utf8") !== b).map(([p]) => p);
  return [...changed, ...walk(OUT).filter((p) => !files.has(p))];
}

/** Compares the hosted catalog with registry/: CORS header, every path and sha256, and the served bytes. */
async function published(base: string): Promise<string[]> {
  type Index = { templates: { path: string; sha256: string }[]; packs?: { path: string; sha256: string }[] };
  const entries = (index: Index) => new Map([...index.templates, ...(index.packs ?? [])].map((e) => [e.path, e.sha256]));
  const local = entries(JSON.parse(readFileSync(join(OUT, "index.json"), "utf8")) as Index);
  const problems: string[] = [];
  const res = await fetch(`${base}index.json`);
  if (res.headers.get("access-control-allow-origin") !== "*") problems.push("index.json is served without Access-Control-Allow-Origin: *");
  let live = new Map<string, string>();
  // The host serves the whole suite's catalog, merged; compare only this tool's own entries.
  const mine = (p: string) => { const n = p.slice(p.lastIndexOf("/") + 1).replace(/\.json$/, ""); return n === "nhi-hub" || n.startsWith("nhi-hub-"); };
  try { live = new Map([...entries((await res.json()) as Index)].filter(([p]) => mine(p))); } catch { problems.push(`index.json is not JSON (HTTP ${res.status}): not published?`); }
  for (const p of local.keys()) if (!live.has(p)) problems.push(`missing from the host: ${p}`);
  for (const p of live.keys()) if (!local.has(p)) problems.push(`on the host but not in registry/: ${p}`);
  for (const [p, h] of local) if (live.has(p) && live.get(p) !== h) problems.push(`different sha256 in the hosted index: ${p}`);
  for (const [p, h] of live) {
    const body = Buffer.from(await (await fetch(base + p)).arrayBuffer());
    if (sha(body) !== h) problems.push(`served bytes don't match the hosted index: ${p}`);
  }
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--published")) {
    const problems = await published(HOSTED);
    for (const p of problems) console.log(`DRIFT ${p}`);
    console.log(`${HOSTED}: ${problems.length} problem(s)`);
    process.exit(problems.length ? 1 : 0);
  }
  const files = build();
  const old = stale(files);
  if (process.argv.includes("--check")) {
    for (const p of old) console.log(`stale: registry/${p}`);
    if (old.length) {
      console.log("Run `node scripts/build-registry.ts` and commit registry/.");
      process.exit(1);
    }
    console.log(`registry OK: ${files.size} files current`);
  } else {
    for (const p of old) if (!files.has(p)) rmSync(join(OUT, p));
    for (const [p, b] of files) {
      mkdirSync(dirname(join(OUT, p)), { recursive: true });
      writeFileSync(join(OUT, p), b);
    }
    console.log(`registry: ${TEMPLATES.length} template(s), ${PACKS.length} pack(s) -> registry/`);
  }
}
