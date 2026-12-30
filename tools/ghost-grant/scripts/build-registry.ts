// Builds the Cronsole template catalog (Registry v1) into registry/. publish-registry.yml mirrors it
// into the private nhi-toolkit-site repo, merged with the suite's other catalogs, which serves it at
// HOSTED, where the Cronsole gallery
// (https://cronsole.ai-automation-tools.dev/) reads it. Modelled on edge-spectrum's
// site/scripts/build-registry.mjs, by way of scope-drift-trimmer's scripts/build-registry.ts.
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
  help: "Absolute path to your clone of ai-automation-tools/nhi-toolkit (GhostGrant is in tools/ghost-grant), with `npm install` and `npm run build` run at its root.",
};
const HOME_DIR = {
  key: "homeDir", label: "GhostGrant home", type: "path", required: true,
  help: "Absolute path to the GHOSTGRANT_HOME you ran `ghostgrant decommission` with (by default the .ghostgrant folder in your home folder). Every run must see the same one, or it finds no records.",
};

// bash names the shell because both commands need one (a pipe or a redirect) and Cronsole runs a
// template without a shell. No `$` anywhere: on a crontab target the line also passes through sh.
export const TEMPLATES: Template[] = [
  {
    schemaVersion: "1.0",
    id: "ghost-grant-recheck",
    name: "GhostGrant: Daily Credential Re-check",
    description:
      "Runs `ghostgrant check --live` once a day, so every retired agent's credentials are asked again at "
      + "24h, 7d, 30d and 90d after decommission. The tokens come from the environment variables you name, "
      + "piped on stdin: in Cronsole set each one as a task secret, elsewhere in the scheduler's environment. "
      + "Each token goes once to its own provider's read-only introspection endpoint and is never written "
      + "anywhere. The run exits 2 when a credential went from dead back to alive (a new ALERT) and 1 when "
      + "the check didn't run, so notify on failure. Needs bash, Node 22.18 or newer, and a clone of "
      + "nhi-toolkit with `npm install` and `npm run build` run at its root.",
    runtime: "bash",
    os: "cross-platform",
    category: "monitoring",
    tags: ["ghost-grant", "credentials", "decommission", "nhi", "revocation"],
    icon: "ShieldCheck",
    trigger: { kind: "schedule", cron: "30 6 * * *" },
    commandTemplate:
      "bash -c \"printenv {{tokenVars}} | GHOSTGRANT_HOME='{{homeDir}}' node '{{repoPath}}/tools/ghost-grant/dist/cli.js' check --live\"",
    parameters: [
      REPO_PATH,
      HOME_DIR,
      {
        key: "tokenVars", label: "Token variables", type: "string", required: true,
        help: "The names (not the values) of the environment variables holding the retired agent's tokens, separated by spaces, for example OLD_AGENT_GH_TOKEN OLD_AGENT_SLACK_TOKEN. An AWS key's variable holds <access key ID>:<secret access key>, then :<session token> if it's temporary. Never leave it empty: printenv with no names prints every variable. A credential with no token reports unknown, never dead.",
      },
    ],
    compatibleTargets: ["cronsole-native", "linux", "macos"],
    execution: { timeoutSec: 300, retries: 0 },
    author: "ai-automation-tools",
    version: "0.2.0",
  },
  {
    schemaVersion: "1.0",
    id: "ghost-grant-report",
    name: "GhostGrant: Weekly Report",
    description:
      "Writes `ghostgrant report <agent> --json` to a file once a week: every live check of one retired agent's "
      + "credentials, each window's answer, any dead-to-alive flip, and the verdict (clean, dead-so-far, unknown, "
      + "alive, flipped or not-checked). It reads the local records only: no provider call, no token. The report "
      + "says what was checked and what each provider answered; it isn't signed and isn't compliance evidence. "
      + "Needs bash, Node 22.18 or newer, and a clone of nhi-toolkit with `npm install` and `npm run build` run at its root.",
    runtime: "bash",
    os: "cross-platform",
    category: "monitoring",
    tags: ["ghost-grant", "credentials", "decommission", "nhi", "report"],
    icon: "FileText",
    trigger: { kind: "schedule", cron: "0 7 * * 1" },
    commandTemplate:
      "bash -c \"GHOSTGRANT_HOME='{{homeDir}}' node '{{repoPath}}/tools/ghost-grant/dist/cli.js' report '{{agent}}' --json > '{{outputFile}}'\"",
    parameters: [
      REPO_PATH,
      HOME_DIR,
      {
        key: "agent", label: "Agent name", type: "string", required: true,
        help: "The `agent` name from the manifest you decommissioned. An unknown name fails the run.",
      },
      {
        key: "outputFile", label: "Report file", type: "path", required: true,
        help: "Where the JSON report goes, overwritten each run. Its shape is the Report type in src/report.ts.",
      },
    ],
    compatibleTargets: ["cronsole-native", "linux", "macos"],
    execution: { timeoutSec: 60, retries: 0 },
    author: "ai-automation-tools",
    version: "0.2.0",
  },
];

const PACKS = [
  {
    id: "ghost-grant",
    name: "GhostGrant: Retired Agent Credentials",
    description: "Re-checks a retired agent's credentials daily against each provider, alerting on a dead-to-alive flip, and writes a weekly JSON report.",
    templateIds: ["ghost-grant-recheck", "ghost-grant-report"],
  },
];

// Mirrors cronsole backend/src/catalog/schema.ts (Registry v1).
const TARGETS = new Set(["windows", "cronsole-native", "macos", "linux", "claude-code", "chatgpt", "gemini"]);
// These commands run on other people's machines. The only shapes allowed are the built CLI in the user's
// clone running the read-only `check --live` (tokens on stdin) or `report --json` into a file, each value a
// parameter. Nothing that decommissions, imports or writes a record.
const COMMAND_SHAPE =
  /^bash -c "(printenv \{\{\w+\}\} \| )?GHOSTGRANT_HOME='\{\{homeDir\}\}' node '\{\{repoPath\}\}\/tools\/ghost-grant\/dist\/cli\.js' (check --live|report '\{\{\w+\}\}' --json > '\{\{\w+\}\}')"$/;

export function validate(t: Template): string[] {
  const errs: string[] = [];
  const req = (ok: unknown, msg: string) => { if (!ok) errs.push(`${t.id}: ${msg}`); };
  req(/^ghost-grant(-[a-z0-9]+)+$/.test(t.id), "id must match ghost-grant-<name> so it can't collide with Cronsole ids");
  req(t.schemaVersion === "1.0" && t.name, "schemaVersion 1.0 and a name are required");
  req(t.trigger?.kind === "schedule" && t.trigger.cron.split(" ").length === 5, "trigger must be a 5-field schedule");
  req(t.compatibleTargets.length && t.compatibleTargets.every((x) => TARGETS.has(x)), "bad compatibleTargets");
  const keys = t.parameters.map((p) => p.key);
  const used = [...t.commandTemplate.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);
  req(used.every((k) => keys.includes(k)), `placeholders without parameters: ${used.filter((k) => !keys.includes(k))}`);
  req(keys.every((k) => used.includes(k)), `parameters the command never uses: ${keys.filter((k) => !used.includes(k))}`);
  // An empty parameter would turn `printenv` into "print every variable" or `report` into a usage error.
  req(t.parameters.every((p) => p.required && p.default === undefined), "every parameter must be required, with no default");
  req(COMMAND_SHAPE.test(t.commandTemplate), "commandTemplate must be the built CLI's `check --live` or `report --json`, as COMMAND_SHAPE allows");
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
  const mine = (p: string) => { const n = p.slice(p.lastIndexOf("/") + 1).replace(/\.json$/, ""); return n === "ghost-grant" || n.startsWith("ghost-grant-"); };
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
