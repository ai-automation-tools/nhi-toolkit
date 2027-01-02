// `npm run build:demo`: the demo page, served at /federation-trust/ on the demo site, written to _site/.
import { mkdirSync, writeFileSync } from "node:fs";
import { render } from "./render.ts";

const OUT = new URL("../_site/", import.meta.url);
mkdirSync(OUT, { recursive: true });
writeFileSync(new URL("index.html", OUT), render());
console.log("Federation Trust demo written to _site/");
