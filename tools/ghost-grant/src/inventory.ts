// The Agent Security Suite's shared inventory format, schema v0.1 or the v0.2 draft, from packages/core.
// `ghostgrant import` reads one, `ghostgrant export --format inventory` writes one, and both
// validate with core's validator. The types below stay loose: this tool only passes most
// fields through.
import { describeSchemaError, INVENTORY_SCHEMA, looksLikeSecret, strings, validateInventory as validate } from "@nhi-toolkit/core";
import { PROVIDERS, type Credential, type Provider } from "./manifest.ts";
import type { CheckResult, DecommissionRecord } from "./records.ts";

type Json = Record<string, unknown>;

export type InventoryCredential = {
  id: string;
  type: string;
  fingerprint?: string;
  lastVerifiedDeadAt?: string | null;
  [k: string]: unknown;
};

export type InventoryIdentity = {
  id: string;
  kind: string;
  platform: string;
  displayName: string;
  status: string;
  credentials?: InventoryCredential[];
  [k: string]: unknown;
};

export type Finding = {
  id: string;
  identityId: string;
  ruleId: string;
  severity: "critical" | "high" | "medium" | "low" | "info";
  title: string;
  evidence?: string;
  remediation?: string;
  status?: string;
  references?: string[];
};

export type Inventory = {
  schemaVersion: "0.1" | "0.2";
  generatedAt: string;
  producer: { name: string; version: string; url?: string };
  identities: InventoryIdentity[];
  findings?: Finding[];
  x?: Json;
};

// What a record keeps from the inventory it was imported from, so an export can hand the
// identity back as it came, with other producers' findings and `x` data unchanged.
// `schemaVersion` is kept only for a v0.2 source, so an export that carries its identity back
// says v0.2 too.
export type ImportedFrom = { identity: InventoryIdentity; findings?: Finding[]; x?: Json; schemaVersion?: "0.2" };

export class InventoryError extends Error {}

export const PRODUCER = "ghost-grant";
export const RULE_STILL_LIVE = `${PRODUCER}/credential-still-live`;
const REPO = "https://github.com/ai-automation-tools/nhi-toolkit";

const DEFS = (INVENTORY_SCHEMA as { $defs: Record<string, { properties: Record<string, { enum?: string[] }> }> }).$defs;
const CREDENTIAL_TYPES = DEFS.credential.properties.type.enum!;
const PLATFORMS = DEFS.identity.properties.platform.enum!;

// The first way `doc` breaks the schema, as "<path> <problem>", or undefined. Messages name
// paths and what the schema wants, never the value, so a pasted secret can't reach the terminal.
export function validateInventory(doc: unknown): string | undefined {
  const e = validate(doc);
  return e ? describeSchemaError(e) : undefined;
}

export function parseInventory(text: string): Inventory {
  if (text.trim() === "") throw new InventoryError("The inventory is empty.");
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    // JSON.parse's own message quotes the text around the error, which could hold a secret.
    throw new InventoryError("The inventory is not valid JSON.");
  }
  for (const [path, s] of strings(doc, "inventory"))
    if (looksLikeSecret(s))
      throw new InventoryError(`${path} looks like a raw secret. An inventory holds fingerprints only.`);
  const e = validateInventory(doc);
  if (e) throw new InventoryError(`${e}.`);
  return doc as Inventory;
}

const KEY = "inventory:"; // record credential key for an imported credential: "inventory:<credential id>"

// A record name from the identity's display name, falling back to its id.
function agentName(identity: InventoryIdentity): string {
  const slug = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[^A-Za-z0-9]+|-+$/g, "").slice(0, 64);
  return slug(identity.displayName) || slug(identity.id);
}

// One record per retired identity GhostGrant can check, plus a reason for each it can't.
export function recordsFromInventory(
  inv: Inventory,
  sha256: string,
  now: Date,
): { records: DecommissionRecord[]; skipped: string[] } {
  const records: DecommissionRecord[] = [];
  const skipped: string[] = [];
  for (const identity of inv.identities.filter((i) => i.status === "retired")) {
    const creds = identity.credentials ?? [];
    const why = !(PROVIDERS as readonly string[]).includes(identity.platform)
      ? `GhostGrant doesn't check ${identity.platform} credentials`
      : creds.length === 0
        ? "it lists no credentials"
        : new Set(creds.map((c) => c.id)).size < creds.length
          ? "two of its credentials share an id"
          : undefined;
    if (why) {
      skipped.push(`${identity.id}: ${why}.`);
      continue;
    }
    const findings = inv.findings?.filter((f) => f.identityId === identity.id && !f.ruleId.startsWith(`${PRODUCER}/`));
    records.push({
      agent: agentName(identity),
      decommissionedAt: now.toISOString(),
      manifestSha256: sha256,
      credentials: creds.map((c): Credential => ({
        provider: identity.platform as Provider,
        type: c.type,
        prefix: "",
        hash: KEY + c.id,
        ...(c.fingerprint && { fingerprint: c.fingerprint }),
      })),
      inventory: {
        identity,
        ...(findings?.length ? { findings } : {}),
        ...(inv.x && { x: inv.x }),
        ...(inv.schemaVersion === "0.2" && { schemaVersion: "0.2" as const }),
      },
    });
  }
  return { records, skipped };
}

// The inventory form of a record decommissioned from a manifest. The manifest's salted
// hashes stay out, as they do in reports.
function identityFromManifest(r: DecommissionRecord): InventoryIdentity {
  const providers = new Set(r.credentials.map((c) => c.provider));
  const [only] = providers;
  return {
    id: `${PRODUCER}:${r.agent}`,
    kind: "ai-agent",
    platform: providers.size === 1 && PLATFORMS.includes(only) ? only : "other",
    displayName: r.agent,
    status: "retired",
    retiredAt: r.decommissionedAt,
    credentials: r.credentials.map((c, i) => ({
      id: `${c.provider}:${c.prefix}:${i + 1}`,
      type: CREDENTIAL_TYPES.includes(c.type) ? c.type : "other",
    })),
  };
}

// Every record as one inventory. A credential's latest dead answer becomes its
// `lastVerifiedDeadAt`; one whose latest definite answer is alive gets a critical finding.
// Only answers from `source` count, and x["ghost-grant"].source says which that was.
export function exportInventory(
  records: DecommissionRecord[],
  source: CheckResult["source"],
  now: Date,
  version: string,
): Inventory {
  const identities: InventoryIdentity[] = [];
  const findings: Finding[] = [];
  const x: [string, unknown][] = [];
  for (const r of records) {
    const history = (r.checks ?? []).filter((c) => c.source === source);
    const base = r.inventory?.identity ?? identityFromManifest(r);
    // Record credentials and inventory credentials line up by position: both are built so.
    const credentials = (base.credentials ?? []).map((ic, i) => {
      const c = r.credentials[i];
      const dead = history.findLast((h) => h.hash === c.hash && h.status === "dead");
      const last = history.findLast((h) => h.hash === c.hash && h.status !== "unknown");
      if (last?.status === "alive")
        findings.push({
          id: `${RULE_STILL_LIVE}/${base.id}/${ic.id}`,
          identityId: base.id,
          ruleId: RULE_STILL_LIVE,
          severity: "critical",
          title: "A retired agent's credential still works",
          evidence:
            `${c.provider} ${c.type} ${ic.id} answered alive at the ${last.window} check (${last.checkedAt})` +
            (source === "mock" ? ", from canned mock responses." : "."),
          remediation: `Revoke it at ${c.provider}, then run ghostgrant check --live to confirm it answers dead.`,
          status: "open",
        });
      return dead ? { ...ic, lastVerifiedDeadAt: dead.checkedAt } : ic;
    });
    identities.push({ ...base, ...(base.credentials && { credentials }) });
    findings.push(...(r.inventory?.findings ?? []));
    x.push(...Object.entries(r.inventory?.x ?? {}).filter(([k]) => k !== PRODUCER));
  }
  return {
    // v0.1 unless an imported identity came from a v0.2 document and may carry its fields.
    schemaVersion: records.some((r) => r.inventory?.schemaVersion === "0.2") ? "0.2" : "0.1",
    generatedAt: now.toISOString(),
    producer: { name: PRODUCER, version, url: REPO },
    identities,
    findings,
    // ponytail: records from different inventories that share an x key keep the last one.
    x: Object.fromEntries([...x, [PRODUCER, { source }]]),
  };
}
