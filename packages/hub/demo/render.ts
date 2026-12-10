// Renders the hub demo's estate into demo/index.html as static HTML. The browser runs no
// inventory code; the page is what `nhi` itself computed (build.ts writes it).
import type { Identity } from "@nhi-toolkit/core";
import { NOW, SOURCES, type Estate } from "./estate.ts";

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const sourceLabel = (instance: string | undefined) => SOURCES.find((s) => s.instance === instance)?.label ?? instance ?? "";

/** Linked accounts: identities joined by any link except used-by, as the hub's owner step does. */
function accounts(ids: Identity[]): Identity[][] {
  const parent = new Map(ids.map((i) => [i.id, i.id]));
  const find = (x: string): string => (parent.get(x) === x ? x : find(parent.get(x)!));
  for (const i of ids) for (const l of i.links ?? []) if (l.rel !== "used-by" && parent.has(l.target)) parent.set(find(i.id), find(l.target));
  const groups = new Map<string, Identity[]>();
  for (const i of ids) groups.set(find(i.id), [...(groups.get(find(i.id)) ?? []), i]);
  return [...groups.values()];
}

function owner(i: Identity): string {
  if (i.owner === null) return `<span class="muted">none on record</span>`;
  if (i.owner === undefined) return `<span class="muted">not recorded</span>`;
  const from = i.provenance?.find((p) => p.field === "owner")?.source;
  return `${esc(i.owner.name ?? i.owner.email)}${i.owner.active === false ? ` <span class="left">(has left)</span>` : ""}` +
    (from && from !== i.source?.instance ? `<span class="who from">from ${esc(sourceLabel(from))}</span>` : "");
}

function findingsTable(e: Estate): string {
  const byId = new Map(e.view.identities.map((i) => [i.id, i]));
  const rows = e.findings.map((f) => {
    const i = byId.get(f.identityId);
    return `<tr>
  <td data-label="Severity"><span class="sev sev-${esc(f.severity)}">${esc(f.severity.toUpperCase())}</span></td>
  <th scope="row">${esc(i ? i.displayName : f.identityId)}<span class="who">${esc(sourceLabel(i?.source?.instance))}</span></th>
  <td data-label="Finding"><p class="f-title">${esc(f.title)}</p><details><summary>Evidence and draft fix</summary><p class="evidence">${esc(f.evidence)}</p><pre>${esc(f.remediation)}</pre></details></td>
  <td data-label="Analyzer"><span class="mono">${esc(f.analyzer)}</span></td>
</tr>`;
  });
  return `<div class="table-wrap stack" tabindex="0" role="region" aria-labelledby="findings-cap"><table>
<caption id="findings-cap">${e.findings.length} findings from three analyzers over the linked view</caption>
<thead><tr><th scope="col">Severity</th><th scope="col">Identity</th><th scope="col">Finding</th><th scope="col">Analyzer</th></tr></thead>
<tbody>
${rows.join("\n")}
</tbody></table></div>`;
}

function accountCards(e: Estate): string {
  const byId = new Map(e.view.identities.map((i) => [i.id, i]));
  const worst = (g: Identity[]) => Math.min(...g.map((i) => e.findings.findIndex((f) => f.identityId === i.id)).map((n) => (n < 0 ? 1e9 : n)));
  const groups = accounts(e.view.identities).sort((a, b) => b.length - a.length || worst(a) - worst(b));
  return groups.map((g, n) => {
    const main = g.find((i) => i.platform !== "identityiq") ?? g[0];
    const rows = g.map((i) => {
      const links = (i.links ?? []).map((l) => `<li><b>${esc(l.rel)}</b> ${esc(byId.get(l.target)?.displayName ?? l.target)} <span class="muted">(${esc(sourceLabel(byId.get(l.target)?.source?.instance))})</span></li>`);
      return `<tr>
  <th scope="row">${esc(sourceLabel(i.source?.instance))}<span class="who mono">${esc(i.id)}</span></th>
  <td data-label="Kind">${esc(i.kind)}${i.status !== "active" ? ` <span class="muted">(${esc(i.status)})</span>` : ""}</td>
  <td data-label="Owner">${owner(i)}</td>
  <td data-label="Links">${links.length ? `<ul class="link-list">${links.join("")}</ul>` : `<span class="muted">none</span>`}</td>
</tr>`;
    });
    const id = `acct-${n + 1}`;
    return `<article class="card" aria-labelledby="${id}">
  <h3 id="${id}">${esc(main.displayName)}<span class="count">${g.length} record${g.length > 1 ? "s" : ""}</span></h3>
  <div class="table-wrap stack" tabindex="0" role="region" aria-labelledby="${id}"><table>
  <thead><tr><th scope="col">Source</th><th scope="col">Kind</th><th scope="col">Owner</th><th scope="col">Links</th></tr></thead>
  <tbody>
${rows.join("\n")}
  </tbody></table></div>
</article>`;
  }).join("\n");
}

function sourcesTable(e: Estate): string {
  const rows = (e.view.syncs ?? []).map((s) => `<tr>
  <th scope="row">${esc(sourceLabel(s.instance))}<span class="who mono">${esc(s.instance)}</span></th>
  <td data-label="Mode">${esc(s.mode)}${s.complete ? "" : " (partial)"}</td>
  <td data-label="Records">${esc(s.counts?.identities)} identities, ${esc(s.counts?.grants)} grants, ${esc(s.counts?.credentials)} credentials</td>
  <td data-label="Data as of"><span class="mono">${esc(String(s.dataTime ?? s.startedAt).slice(0, 10))}</span></td>
</tr>`);
  return `<div class="table-wrap stack" tabindex="0" role="region" aria-labelledby="sources-cap"><table>
<caption id="sources-cap">One snapshot per source, linked in the current view, never merged</caption>
<thead><tr><th scope="col">Source</th><th scope="col">Mode</th><th scope="col">Records</th><th scope="col">Data as of</th></tr></thead>
<tbody>
${rows.join("\n")}
</tbody></table></div>`;
}

export function render(e: Estate, template: string): string {
  const star = e.view.identities.find((i) => i.displayName === "svc-invoice-export" && i.platform === "azure-entra");
  const starFindings = e.findings.filter((f) => f.identityId === star?.id);
  if (!star || starFindings.filter((f) => f.severity === "high").length < 3) throw new Error("the demo estate no longer shows its planted problem");
  const content = `<div class="hero">
  <p class="eyebrow"><b>ai-automation-tools</b> · NHI Toolkit inventory hub</p>
  <h1>One account, three systems, <em>one problem none of them shows alone</em></h1>
  <p class="lede">A fictional estate: Entra ID, a One Identity Safeguard vault and an IGA, each synced into its own snapshot by <span class="mono">nhi sync</span>. The hub links the records that name the same account by exact keys, takes each account&#39;s owner by source precedence, and runs three analyzers over the result. This page is what that code produced, ${esc(e.view.identities.length)} records in all.</p>
  <div class="banner banner-high" role="status">
    <p class="eyebrow">Found only by linking the sources</p>
    <p class="banner-line"><span class="mono">svc-invoice-export</span>: privileged in Entra ID, vaulted nowhere, owned by a leaver</p>
    <p class="banner-title">Entra ID says it holds <span class="mono">Directory.ReadWrite.All</span> and a client secret, and lists no owner. The vault has no record of it. The IGA names its owner, Pat Leaver, whose own account is disabled. Each system alone shows one harmless-looking fact.</p>
  </div>
</div>

<section id="findings-section" aria-labelledby="findings-h">
  <p class="eyebrow">Findings</p>
  <h2 id="findings-h">Most severe first</h2>
  <p class="sub">From Scope Drift Trimmer, unvaulted-privileged and orphan-owner. Each fix is a draft for a human to review and run; nothing here changes anything.</p>
  ${findingsTable(e)}
</section>

<section id="accounts-section" aria-labelledby="accounts-h">
  <p class="eyebrow">Accounts</p>
  <h2 id="accounts-h">Records linked, never merged</h2>
  <p class="sub">Records from different sources that share an exact key (<span class="mono">appid:</span>, <span class="mono">sid:</span>, <span class="mono">pam:</span>) are one account. Owners come from the IGA first, then the vault, then the directory; &ldquo;from&rdquo; names the source that supplied it.</p>
  <div class="grid">
${accountCards(e)}
  </div>
</section>

<section id="sources-section" aria-labelledby="sources-h">
  <p class="eyebrow">Sources</p>
  <h2 id="sources-h">Three syncs</h2>
  ${sourcesTable(e)}
</section>

<section id="about" aria-labelledby="about-h">
  <p class="eyebrow">Run it yourself</p>
  <h2 id="about-h">The same commands, on your exports</h2>
  <p class="sub">Every source here was read from exported pages. Fifteen of the seventeen sources can also be pulled live, read-only, with credentials passed by reference. See the <a href="https://nhi-toolkit.ai-automation-tools.dev/docs/hub-live.html#sources">docs</a>, one page per source.</p>
  <pre>nhi sync entra:contoso --from entra-export
nhi sync safeguard:prod --from safeguard-export
nhi sync scim:iga --from iga-export
nhi export > estate.json
nhi-unvaulted estate.json
nhi-orphans estate.json
nhi mcp            # the same view for an AI agent, read-only</pre>
  <p class="sub">Data time: <span class="mono">${esc(NOW.toISOString().slice(0, 10))}</span>.</p>
</section>`;
  return template.replace("<!--CONTENT-->", content);
}
