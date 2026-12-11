// The hub demo's estate: three fictional sources synced, linked and analyzed by the hub's own
// code, exactly as `nhi sync … --from` and `nhi export` would, into a throwaway NHI_HOME.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Finding, Inventory } from "@nhi-toolkit/core";
import { analyze as orphanOwner } from "@nhi-toolkit/orphan-owner/engine";
import { analyze as scopeDrift } from "@nhi-toolkit/scope-drift-trimmer/engine";
import { analyze as unvaulted } from "@nhi-toolkit/unvaulted-privileged/engine";
import { buildSnapshot } from "../src/sync.ts";
import { currentView } from "../src/view.ts";
import { writeSnapshot } from "../src/write.ts";

const CORE_FIXTURES = new URL("../../core/tests/fixtures/", import.meta.url);
export const SOURCES = [
  { instance: "entra:contoso", label: "Entra ID", dir: new URL("entra-graph/", CORE_FIXTURES) },
  { instance: "safeguard:prod", label: "One Identity Safeguard (PAM)", dir: new URL("safeguard/", CORE_FIXTURES) },
  { instance: "scim:iga", label: "IGA over SCIM 2.0", dir: new URL("./estate/iga/", import.meta.url) },
] as const;
/** The estate's data time; the demo's clock, so the page never changes between builds. */
export const NOW = new Date("2026-11-05T00:00:00Z");

export interface Estate {
  view: Inventory;
  findings: (Finding & { analyzer: string })[];
}

export function buildEstate(): Estate {
  const home = mkdtempSync(join(tmpdir(), "nhi-demo-"));
  try {
    for (const s of SOURCES) {
      const files = readdirSync(s.dir).map((name) => ({ name, content: readFileSync(new URL(name, s.dir), "utf8") }));
      writeSnapshot(home, s.instance, buildSnapshot(s.instance, files, NOW));
    }
    const view = currentView(home, NOW);
    const tag = (analyzer: string, fs: Finding[]) => fs.map((f) => ({ ...f, analyzer }));
    const RANK = ["critical", "high", "medium", "low", "info"];
    const findings = [
      ...tag("Scope Drift Trimmer", scopeDrift({ name: "nhi-view.json", content: JSON.stringify(view) }, { now: NOW }).findings),
      ...tag("unvaulted-privileged", unvaulted(view).findings),
      ...tag("orphan-owner", orphanOwner(view).findings),
    ].sort((a, b) => RANK.indexOf(a.severity) - RANK.indexOf(b.severity) || a.identityId.localeCompare(b.identityId));
    return { view, findings };
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}
