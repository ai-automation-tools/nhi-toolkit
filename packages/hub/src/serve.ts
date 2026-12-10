// `nhi mcp`'s entry, kept apart from main.ts so the MCP process never loads a connector, the HTTP
// client, the secret resolver or the sync code (ADR-002). tests/mcp.test.ts walks this import graph.
import { parseArgs } from "node:util";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { createServer } from "./mcp.ts";
import { nhiHome, parseInstance } from "./store.ts";

const USAGE = `Usage: nhi mcp [--instance <connector>:<name>]...

  Serves the inventory to AI agents over MCP (stdio), read-only. --instance limits it to the
  sources named. Calls are logged to $NHI_HOME/mcp-audit.log.`;

/** Runs until stdin closes. Nothing but protocol may reach stdout. */
export async function serveMcp(argv: string[], env = process.env): Promise<number> {
  let values;
  try {
    ({ values } = parseArgs({ args: argv, options: { instance: { type: "string", multiple: true }, help: { type: "boolean", short: "h" } } }));
    for (const i of values.instance ?? []) parseInstance(i);
  } catch (e) {
    console.error(`nhi: ${(e as Error).message}\n\n${USAGE}`);
    return 2;
  }
  if (values.help) return (console.error(USAGE), 0);
  console.log = console.error;
  await createServer({ home: nhiHome(env), allow: values.instance }).connect(new StdioServerTransport());
  return 0;
}
