#!/usr/bin/env node
import { parseArgs } from "node:util";
import { analyze, failsAt, SEVERITIES } from "./engine.ts";
import { InventoryError } from "./inventory.ts";
import { readInputs, writeJson, writeText } from "./io.ts";
import { mergeInventories } from "./merge.ts";
import { reviewCsv } from "./review.ts";
import type { Severity } from "@nhi-toolkit/core";
import { VERSION } from "./version.ts";

const USAGE = `Usage: sdt analyze <inventory.json> [options]
       sdt analyze <export files or folders...> [options]
       sdt merge <inventory.json> <inventory.json...> [options]
       sdt --version

  Export files are AWS CLI output (IAM Access Analyzer unused-access findings, the analyzer,
  its recommendations, IAM last-accessed reports), Microsoft Graph exports (service
  principals, appRoleAssignments, oauth2PermissionGrants, servicePrincipalSignInActivities),
  GitHub App installations (GET /orgs/{org}/installations) and Okta exports (service apps,
  their scope grants, the System Log).
  A folder stands for every .json file in it. The export commands:
  https://nhi-toolkit.ai-automation-tools.dev/docs/scope-drift-trimmer-exports.html

  merge combines inventories from GhostGrant, MCPFrisk, sdt and other suite tools by identity
  id, then analyzes the result. Where two disagree, the newest data wins:
  https://nhi-toolkit.ai-automation-tools.dev/docs/scope-drift-trimmer-analyze.html#merge-inventories

  --out <file>          write the inventory with scope-drift-trimmer findings added
  --csv <file>          write an access-review CSV, one row per grant
  --fail-on <severity>  exit 1 when a finding is at or above: ${SEVERITIES.join(", ")}

Exit codes: 0 ok, 1 --fail-on threshold reached, 2 bad usage or an invalid input.`;

function main(argv: string[]): number {
  let args;
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        out: { type: "string" },
        csv: { type: "string" },
        "fail-on": { type: "string" },
        version: { type: "boolean", short: "v" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (e) {
    console.error(`${(e as Error).message}\n\n${USAGE}`);
    return 2;
  }
  const { values, positionals } = args;
  if (values.version) {
    console.log(`sdt ${VERSION}`);
    return 0;
  }
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  const [command, ...paths] = positionals;
  if ((command !== "analyze" && command !== "merge") || paths.length === 0) {
    console.error(USAGE);
    return 2;
  }
  const failOn = values["fail-on"];
  if (failOn !== undefined && !SEVERITIES.includes(failOn as Severity)) {
    console.error(`--fail-on must be one of ${SEVERITIES.join(", ")}`);
    return 2;
  }

  let result;
  let merged;
  try {
    const files = readInputs(paths);
    if (command === "merge") merged = mergeInventories(files);
    result = analyze(merged?.file ?? files);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (e instanceof InventoryError || code === "ENOENT" || code === "EISDIR") {
      console.error(`sdt: ${(e as Error).message}`);
      return 2;
    }
    throw e;
  }
  if (values.out) writeJson(values.out, result.document);
  if (values.csv) writeText(values.csv, reviewCsv(result));
  if (merged) console.log(merged.note);
  console.log(result.summary);
  for (const file of [values.out, values.csv]) if (file) console.log(`Wrote ${file}`);
  return failOn && failsAt(result.findings, failOn as Severity) ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
