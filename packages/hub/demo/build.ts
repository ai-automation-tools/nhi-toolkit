// `npm run build:demo`: the hub demo, served at /hub/ on the demo site, written to _site/.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { buildEstate } from "./estate.ts";
import { render } from "./render.ts";

const OUT = new URL("../_site/", import.meta.url);
mkdirSync(OUT, { recursive: true });
writeFileSync(new URL("index.html", OUT), render(buildEstate(), readFileSync(new URL("./index.html", import.meta.url), "utf8")));
copyFileSync(new URL("./favicon.svg", import.meta.url), new URL("favicon.svg", OUT));
console.log("Hub demo written to _site/");
