// The access-review CSV: one row per grant, with blank columns for the reviewer's decision.
import type { Analysis } from "./engine.ts";
import type { SdtExtensions } from "./inventory.ts";
import { gradeUse, type RuleFinding } from "./rules.ts";
import { clean } from "@nhi-toolkit/core";
import type { Finding } from "@nhi-toolkit/core";

export const REVIEW_COLUMNS = [
  "Identity", "Identity ID", "Platform", "Kind", "Status", "Owner", "Owner email", "Identity last used",
  "Permission", "Access", "Resource", "Granted", "Grant last used", "Use", "Use basis",
  "Grant findings", "Identity findings", "Evidence", "Data as of",
  "Decision", "Reviewer", "Reviewed on", "Comments",
] as const;

/**
 * One RFC 4180 cell. Names come from the exported platform, so one a spreadsheet would run as a
 * formula gets a leading apostrophe.
 */
function cell(value: unknown): string {
  const text = clean(value ?? "");
  const safe = /^\s*[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

const label = (f: Finding) => `${f.severity} ${f.ruleId}${f.status && f.status !== "open" ? ` (${f.status})` : ""}`;

/** Every identity and grant of an analysis, passing ones too: a review signs off on those as well. */
export function reviewCsv({ document, findings }: Analysis): string {
  const dataTime = (document.x!["scope-drift-trimmer"] as SdtExtensions).dataTime!;
  // This run's findings say which grants they are about; the document's copies don't.
  const grantIds = new Map(findings.map((f: RuleFinding) => [f.id, f.grantIds]));
  const byIdentity = new Map<string, Finding[]>();
  for (const f of document.findings ?? []) byIdentity.set(f.identityId, [...(byIdentity.get(f.identityId) ?? []), f]);

  const rows = document.identities.flatMap((i) => {
    const all = byIdentity.get(i.id) ?? [];
    const grants = i.grants?.length ? i.grants : [undefined];
    return grants.map((g) => {
      const onGrant = all.filter((f) => g && grantIds.get(f.id)?.includes(g.id));
      const onIdentity = all.filter((f) => !grantIds.get(f.id)?.length);
      const use = g && gradeUse(i, g, Date.parse(dataTime));
      return [
        i.displayName, i.id, i.platform, i.kind, i.status,
        i.owner === undefined ? "not in the source data" : (i.owner?.name ?? i.owner?.team ?? (i.owner?.email ? "" : "none recorded")),
        i.owner?.email, i.lastUsedAt,
        g?.permission, g?.access, g?.resource, g?.grantedAt, g?.lastUsedAt, use?.use, use?.basis,
        onGrant.map(label).join("; "), onIdentity.map(label).join("; "),
        [...onGrant, ...onIdentity].map((f) => f.evidence).filter(Boolean).join(" | "),
        dataTime, "", "", "", "",
      ];
    });
  });
  // Excel reads a CSV as UTF-8 only when it starts with a byte order mark.
  return String.fromCharCode(0xfeff) + [REVIEW_COLUMNS, ...rows].map((r) => `${r.map(cell).join(",")}\r\n`).join("");
}
