// The `nhi` CLI's logic (src/cli.ts runs it). Read-only toward every source; writes only
// snapshots under $NHI_HOME.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { clean, InventoryError, type InputFile } from "@nhi-toolkit/core";
import { analyze as drift } from "@nhi-toolkit/drift/engine";
import { CONNECTORS } from "./connectors.ts";
import { diffSnapshots, formatDiff } from "./diff.ts";
import { nhiHome, readSnapshot, snapshots } from "./store.ts";
import { writeSnapshot } from "./write.ts";
import { loadInstanceConfig, pullSnapshot, type LiveDeps } from "./live.ts";
import { buildSnapshot } from "./sync.ts";
import { VERSION } from "./version.ts";
import { currentView, filterIdentities, ownerState, type Filter, type OwnerState } from "./view.ts";

const USAGE = `Usage: nhi sync <connector>:<name> [--from <folder>]
       nhi list [--orphans] [--kind <k>] [--platform <p>] [--status <s>] [--owner none|unknown|known] [--json]
       nhi show <identity id>
       nhi export [--out <file>]
       nhi diff <connector>:<name> [<from> [<to>]] [--drift] [--json]
       nhi mcp [--instance <connector>:<name>]...
       nhi --version

  sync    reads a source's exported pages from a folder (--from), or pulls them live, read-only,
          with the instance's settings in $NHI_HOME/config.json; stores a snapshot under
          $NHI_HOME (default ~/.nhi). Connectors: ${Object.keys(CONNECTORS).join(", ")}
          (live: ${Object.values(CONNECTORS).filter((c) => c.live).map((c) => c.id).join(", ") || "none yet"}).
  list    the newest snapshot of every source, one identity a line. --orphans: no owner
          recorded, or none on record.
  show    one identity with its grants, credentials, links and source, as JSON.
  export  the same view as one agent inventory (schema v0.2) for the analyzers.
  diff    what changed between two snapshots of one source, the last two by default
          (snapshot names as in $NHI_HOME/snapshots/<connector>/<name>/, without .json).
          --drift: only the access that grew (the drift analyzer), exit 3 when there is some.
  mcp     serves the inventory to AI agents over MCP (stdio), read-only; --instance limits
          it to the sources named. Calls are logged to $NHI_HOME/mcp-audit.log.

Exit codes: 0 ok, 1 nothing matched, 2 bad usage or an invalid input, 3 drift found (diff --drift).`;

const OWNER_STATES: OwnerState[] = ["none", "unknown", "known"];

/** Every file directly in the folder, by name; the connector decides what it reads. */
const readFolder = (dir: string): InputFile[] =>
  readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && !e.name.startsWith("."))
    .map((e) => e.name)
    .sort()
    .map((name) => ({ name, content: readFileSync(join(dir, name), "utf8") }));

export function main(argv: string[], now = new Date(), env = process.env, deps: LiveDeps = {}): number | Promise<number> {
  let args;
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        from: { type: "string" },
        out: { type: "string" },
        json: { type: "boolean" },
        drift: { type: "boolean" },
        orphans: { type: "boolean" },
        kind: { type: "string" },
        platform: { type: "string" },
        status: { type: "string" },
        owner: { type: "string" },
        version: { type: "boolean", short: "v" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (e) {
    console.error(`${(e as Error).message}\n\n${USAGE}`);
    return 2;
  }
  const { values: o, positionals: [cmd, ...rest] } = args;
  if (o.version) return (console.log(`nhi ${VERSION}`), 0);
  if (o.help) return (console.log(USAGE), 0);
  const home = nhiHome(env);
  try {
    switch (cmd) {
      case "sync": {
        if (rest.length !== 1) break;
        if (!o.from) return syncLive(home, rest[0], now, { env, ...deps });
        const doc = buildSnapshot(rest[0], readFolder(o.from), now);
        const path = writeSnapshot(home, rest[0], doc);
        const c = doc.syncs![0].counts!;
        console.log(`${rest[0]}: ${c.identities} identities, ${c.grants} grants, ${c.credentials} credentials`);
        if (!doc.syncs![0].complete) console.log(`Partial: ${clean(doc.syncs![0].error)}`);
        console.log(`Wrote ${path}`);
        return 0;
      }
      case "list": {
        if (rest.length !== 0) break;
        if (o.owner !== undefined && !OWNER_STATES.includes(o.owner as OwnerState)) {
          console.error(`--owner must be one of ${OWNER_STATES.join(", ")}`);
          return 2;
        }
        const f: Filter = { kind: o.kind, platform: o.platform, status: o.status, owner: o.owner as OwnerState | undefined, orphans: o.orphans };
        const found = filterIdentities(currentView(home, now).identities, f);
        if (o.json) console.log(JSON.stringify(found, null, 2));
        else for (const i of found) {
          const owner = ownerState(i) === "known" ? (i.owner?.email ?? i.owner?.name ?? i.owner?.team ?? "known") : `owner ${ownerState(i)}`;
          console.log([i.id, i.kind, i.status, owner, i.source?.instance ?? "-"].map(clean).join("  "));
        }
        return found.length ? 0 : 1;
      }
      case "show": {
        if (rest.length !== 1) break;
        const identity = currentView(home, now).identities.find((i) => i.id === rest[0]);
        if (!identity) {
          console.error(`nhi: no identity ${clean(rest[0])}`);
          return 1;
        }
        // JSON escapes every control character, so hostile source text can't drive the terminal.
        console.log(JSON.stringify(identity, null, 2));
        return 0;
      }
      case "diff": {
        if (rest.length < 1 || rest.length > 3) break;
        const [instance, ...picked] = rest;
        const names = snapshots(home, instance);
        const [from, to] = picked.length === 2 ? picked : picked.length === 1 ? [picked[0], names.at(-1)] : names.slice(-2);
        if (!from || !to) {
          console.error(`nhi: diff needs two snapshots of ${clean(instance)}; it has ${names.length}`);
          return 2;
        }
        const [before, after] = [readSnapshot(home, instance, from), readSnapshot(home, instance, to)];
        if (o.drift) {
          const r = drift(before, after);
          if (o.json) console.log(JSON.stringify({ instance, from, to, ...r }, null, 2));
          else {
            console.log(`${instance}: ${from} -> ${to}`);
            for (const f of r.findings) console.log(`${f.severity.padEnd(8)} ${clean(f.identityId)}  ${clean(f.title)}`);
            console.log(`${r.findings.length} drift finding(s)`);
          }
          return r.findings.length ? 3 : 0;
        }
        const d = diffSnapshots(before, after);
        if (o.json) console.log(JSON.stringify({ instance, from, to, ...d }, null, 2));
        else console.log([`${instance}: ${from} -> ${to}`, ...formatDiff(d).map(clean)].join("\n"));
        return 0;
      }
      case "export": {
        if (rest.length !== 0) break;
        const text = `${JSON.stringify(currentView(home, now), null, 2)}\n`;
        if (o.out) writeFileSync(o.out, text);
        else process.stdout.write(text);
        return 0;
      }
    }
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (e instanceof InventoryError || code === "ENOENT" || code === "ENOTDIR" || code === "EEXIST") {
      console.error(`nhi: ${(e as Error).message}`);
      return 2;
    }
    throw e;
  }
  console.error(USAGE);
  return 2;
}

/** `nhi sync <instance>` with no --from: a live pull, written only when the whole snapshot is good. */
async function syncLive(home: string, instance: string, now: Date, deps: LiveDeps): Promise<number> {
  try {
    const { doc, calls, warnings } = await pullSnapshot(instance, loadInstanceConfig(home, instance), now, deps);
    const path = writeSnapshot(home, instance, doc);
    const c = doc.syncs![0].counts!;
    console.log(`${instance}: ${c.identities} identities, ${c.grants} grants, ${c.credentials} credentials (live, ${calls} reads)`);
    if (!doc.syncs![0].complete) console.log(`Partial: ${clean(doc.syncs![0].error)}`);
    for (const w of warnings) console.log(`Note: ${clean(w)}`);
    console.log(`Wrote ${path}`);
    return 0;
  } catch (e) {
    if (e instanceof InventoryError) {
      console.error(`nhi: ${clean(e.message)}`);
      return 2;
    }
    throw e;
  }
}
