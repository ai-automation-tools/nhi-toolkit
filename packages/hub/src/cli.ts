#!/usr/bin/env node
import { main, serveMcp } from "./main.ts";

const argv = process.argv.slice(2);
if (argv[0] === "mcp") process.exitCode = await serveMcp(argv.slice(1));
else process.exitCode = main(argv);
