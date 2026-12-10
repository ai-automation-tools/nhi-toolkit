#!/usr/bin/env node
// Two entries, loaded apart: `nhi mcp` must never load the connectors (see serve.ts).
const argv = process.argv.slice(2);
process.exitCode = argv[0] === "mcp"
  ? await (await import("./serve.ts")).serveMcp(argv.slice(1))
  : await (await import("./main.ts")).main(argv);
