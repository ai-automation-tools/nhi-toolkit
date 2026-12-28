// Environment isolation (OWASP NHI8). One identity or secret that works in production and in a
// non-production environment carries a dev-side leak into prod. Environment comes from an
// `env:<name>` tag, then from the caller's patterns (name or id for an identity, resource for a
// grant), else it is unknown: this never guesses from fuzzy similarity.
import type { Finding, Identity, Inventory } from "@nhi-toolkit/core";

export const RULES = {
  spans: "env-isolation/identity-spans-envs",
  reaches: "env-isolation/nonprod-reaches-prod",
  credential: "env-isolation/shared-credential-across-envs",
  linked: "env-isolation/linked-across-envs",
} as const;

export const ENVS = ["prod", "staging", "test", "dev"] as const;
export type Env = (typeof ENVS)[number];
/** Patterns (regular expressions, as strings) per environment name; the caller's `env-map.json`. */
export type EnvMap = Record<string, string[]>;

export interface Result {
  findings: Finding[];
  notes: string[];
  summary: { checked: number; withEnvironment: number; withoutEnvironment: number; crossing: number };
}

const ALIASES: Record<string, Env> = {
  prod: "prod", production: "prod", prd: "prod", live: "prod",
  staging: "staging", stage: "staging", stg: "staging", preprod: "staging",
  test: "test", testing: "test", qa: "test", uat: "test",
  dev: "dev", development: "dev", develop: "dev", sandbox: "dev",
};
const OWASP = "https://owasp.org/www-project-non-human-identities-top-10/";

export const normalizeEnv = (name: string): Env | undefined => ALIASES[name.trim().toLowerCase()];

/** Throws an Error naming the bad key or pattern. */
export function compileEnvMap(map: unknown): [Env, RegExp][] {
  if (typeof map !== "object" || map === null || Array.isArray(map)) throw new Error("env map must be an object of environment name to a list of patterns");
  const out: [Env, RegExp][] = [];
  for (const [key, patterns] of Object.entries(map)) {
    const env = normalizeEnv(key);
    if (!env) throw new Error(`env map: "${key}" is not an environment (use prod, staging, test or dev)`);
    if (!Array.isArray(patterns) || patterns.some((p) => typeof p !== "string")) throw new Error(`env map: "${key}" must be a list of pattern strings`);
    for (const p of patterns as string[]) {
      try { out.push([env, new RegExp(p, "i")]); } catch { throw new Error(`env map: "${p}" is not a valid pattern`); }
    }
  }
  return out;
}

export function analyze(doc: Inventory, envMap: unknown = {}): Result {
  const rules = compileEnvMap(envMap);
  // prod always wins when several environments match: it is the most privileged.
  const fromPatterns = (...texts: (string | undefined)[]): Env | undefined => {
    const hit = new Set(rules.filter(([, re]) => texts.some((t) => t !== undefined && re.test(t))).map(([e]) => e));
    return ENVS.find((e) => hit.has(e));
  };
  const envOf = (i: Identity): Env | undefined => {
    const tagged = (i.tags ?? []).flatMap((t) => (t.toLowerCase().startsWith("env:") ? [normalizeEnv(t.slice(4))] : [])).filter((e): e is Env => !!e);
    return ENVS.find((e) => tagged.includes(e)) ?? fromPatterns(i.displayName, i.id);
  };

  const active = doc.identities.filter((i) => i.status === "active");
  const env = new Map(active.map((i) => [i.id, envOf(i)]));
  const name = new Map(doc.identities.map((i) => [i.id, i.displayName]));
  const label = (id: string) => (name.has(id) ? `"${name.get(id)}"` : id);
  const findings: Finding[] = [];
  const crossing = new Set<string>();
  const add = (i: Identity, rule: string, severity: Finding["severity"], title: string, evidence: string, remediation: string, key = "") => {
    crossing.add(i.id);
    findings.push({ id: `${rule}:${i.id}${key}`, identityId: i.id, ruleId: rule, severity, title, evidence, remediation, status: "open", references: [OWASP], owaspNhi: ["NHI8"] });
  };

  for (const i of active) {
    const own = env.get(i.id);
    const prodGrants = (i.grants ?? []).filter((g) => fromPatterns(g.resource) === "prod");
    if (own && own !== "prod" && prodGrants.length) {
      const g = prodGrants[0];
      add(i, RULES.reaches, "high", `${own} identity "${i.displayName}" reaches prod`,
        `"${i.displayName}" (${i.platform}) is ${own} but holds ${g.permission} on ${g.resource}, which is prod${prodGrants.length > 1 ? ` (${prodGrants.length} prod grants)` : ""}.`,
        `Split into one identity per environment and remove ${g.permission} on ${g.resource} from "${i.displayName}".`);
      continue;
    }
    const seen = new Set((i.grants ?? []).flatMap((g) => fromPatterns(g.resource) ?? []));
    if (own) seen.add(own);
    if (seen.has("prod") && seen.size > 1) {
      const list = ENVS.filter((e) => seen.has(e));
      add(i, RULES.spans, "high", `"${i.displayName}" spans ${list.join(" and ")}`,
        `"${i.displayName}" (${i.platform}) has access that resolves to ${list.join(", ")}.`,
        `Split "${i.displayName}" into one identity per environment, each holding only that environment's grants.`);
    }
  }

  const holders = new Map<string, Set<string>>();
  for (const i of active) for (const c of i.credentials ?? []) {
    if (!c.fingerprint || c.revokedAt) continue;
    holders.set(c.fingerprint, (holders.get(c.fingerprint) ?? new Set()).add(i.id));
  }
  for (const [fp, ids] of holders) {
    const envs = new Set([...ids].flatMap((id) => env.get(id) ?? []));
    if (envs.size < 2) continue;
    for (const id of ids) {
      const i = active.find((x) => x.id === id)!;
      const others = [...ids].filter((x) => x !== id);
      add(i, RULES.credential, "high", `"${i.displayName}" shares a credential across environments`,
        `Credential ${fp} on "${i.displayName}" (${env.get(id) ?? "unknown"}) is also held by ${others.map((o) => `${label(o)} (${env.get(o) ?? "unknown"})`).join(", ")}.`,
        `Issue each environment its own credential and revoke the shared one once every holder has moved.`, `:${fp}`);
    }
  }

  for (const i of active) {
    const own = env.get(i.id);
    const other = [...new Set((i.links ?? []).filter((l) => l.rel === "same-as").map((l) => l.target))].find((t) => {
      const e = env.get(t);
      return own && e && e !== own;
    });
    // each linked pair is reported once, on the identity whose id sorts first
    if (other && i.id < other) {
      add(i, RULES.linked, "medium", `"${i.displayName}" is linked to another environment`,
        `"${i.displayName}" (${own}) is the same identity as ${label(other)} (${env.get(other)}).`,
        `Confirm the link: if these are one identity, it works in two environments; if not, correct the correlation keys.`);
    }
  }

  const known = active.filter((i) => env.get(i.id)).length;
  const notes = active.length > known ? [`${active.length - known} of ${active.length} active identities have no environment (tag env:<name> or pass an env map), so a clean result doesn't cover them.`] : [];
  return { findings, notes, summary: { checked: active.length, withEnvironment: known, withoutEnvironment: active.length - known, crossing: crossing.size } };
}
