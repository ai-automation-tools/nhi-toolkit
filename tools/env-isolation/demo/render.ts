// Renders the demo as static HTML: the page is what the analyzer computed, the browser runs nothing.
import { analyze } from "../src/engine.ts";
import { ENV_MAP, estate } from "./estate.ts";

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function render(): string {
  const r = analyze(estate, ENV_MAP);
  const flagged = new Set(r.findings.map((f) => f.identityId));
  const rows = r.findings.map((f) => `<tr><td class="${esc(f.severity)}">${esc(f.severity)}</td><td><code>${esc(f.ruleId)}</code></td><td>${esc(f.title)}<br><span class="muted">${esc(f.evidence)}</span><br><span class="fix">Fix: ${esc(f.remediation)}</span></td></tr>`).join("\n");
  const clean = estate.identities.filter((i) => !flagged.has(i.id)).map((i) => `<li>${esc(i.displayName)}</li>`).join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Env Isolation demo</title>
<meta name="build" content="__BUILD_SHA__">
<link rel="icon" type="image/svg+xml" href="../favicon.svg">
<style>
:root { color-scheme: dark; --bg: #060606; --fg: #e4e4e7; --muted: #a1a1aa; --line: #27272a; --accent: #2dd4bf; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 15px/1.6 Inter, system-ui, sans-serif; }
main { max-width: 960px; margin: 0 auto; padding: 40px 20px 64px; }
h1 { font-size: 24px; margin: 0 0 8px; } p { color: var(--muted); }
table { width: 100%; border-collapse: collapse; } td { border-top: 1px solid var(--line); padding: 10px 8px; vertical-align: top; }
.high { color: #f87171; font-weight: 600; } .medium { color: #fbbf24; font-weight: 600; } .muted { color: var(--muted); } .fix { color: var(--accent); }
a { color: var(--accent); }
</style>
</head>
<body>
<main>
<h1>Env Isolation</h1>
<p>Which identities, grants and credentials work in production and in a non-production environment? Fictional estate, nothing is called. <a href="../">All demos</a></p>
<p>${r.summary.checked} identities checked, ${r.summary.withEnvironment} with an environment, ${r.summary.crossing} crossing. ${esc(r.notes.join(" "))}</p>
<table>
<tbody>
${rows}
</tbody>
</table>
<h2>Clean</h2>
<p>A correctly split pair shows nothing: one identity per environment, each with only its own grants and its own credential.</p>
<ul>${clean}</ul>
</main>
</body>
</html>
`;
}
