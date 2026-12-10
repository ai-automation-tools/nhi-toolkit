// Credentials by reference only (ADR-002): `env:NAME` reads an environment variable, `cmd:<command>`
// runs a command (a vault CLI, `az account get-access-token`) and takes its output. Resolved at
// call time, held in memory for one sync, never written anywhere. A literal value is refused.
import { exec } from "node:child_process";
import { InventoryError, looksLikeSecret } from "@nhi-toolkit/core";

export const CMD_TIMEOUT_MS = 30_000;

export interface SecretDeps {
  env?: NodeJS.ProcessEnv;
  run?: (command: string) => Promise<string>;
}

const runCommand = (command: string) =>
  new Promise<string>((resolve, reject) => {
    // The command is the user's own, from their own config, so it runs in their shell.
    exec(command, { timeout: CMD_TIMEOUT_MS, windowsHide: true, maxBuffer: 1 << 20 }, (err, stdout) => {
      if (err) reject(new InventoryError(`cmd: reference failed (${err.killed ? "timed out" : `exit ${err.code ?? "?"}`})`));
      else resolve(stdout);
    });
  });

/** Whether a config value is a reference rather than a value. */
export const isReference = (v: unknown): v is string => typeof v === "string" && /^(env:[A-Za-z_][A-Za-z0-9_]*|cmd:.+)$/s.test(v);

export async function resolveSecret(ref: string, deps: SecretDeps = {}): Promise<string> {
  if (!isReference(ref)) throw new InventoryError("a credential must be env:NAME or cmd:<command>, never the value itself");
  if (ref.startsWith("env:")) {
    const name = ref.slice(4);
    const v = (deps.env ?? process.env)[name];
    if (!v) throw new InventoryError(`environment variable ${name} is not set`);
    return v;
  }
  const out = (await (deps.run ?? runCommand)(ref.slice(4))).trim();
  if (!out) throw new InventoryError("cmd: reference printed nothing");
  return out;
}

/** Fields whose name says they hold a credential: their value must be a reference. */
const CREDENTIAL_FIELD = /secret|password|token|apikey|api_key|credential|privatekey/i;

/** Refuses a config that holds a credential value instead of a reference, naming the field only. */
export function checkNoLiteralSecrets(config: unknown, path = "config"): void {
  if (typeof config === "string") {
    if (looksLikeSecret(config) && !isReference(config)) throw new InventoryError(`${path} holds what looks like a credential; use env:NAME or cmd:<command>`);
    return;
  }
  if (Array.isArray(config)) return config.forEach((v, i) => checkNoLiteralSecrets(v, `${path}[${i}]`));
  if (config && typeof config === "object") {
    for (const [k, v] of Object.entries(config)) {
      if (CREDENTIAL_FIELD.test(k) && typeof v === "string" && !isReference(v)) {
        throw new InventoryError(`${path}.${k} must be env:NAME or cmd:<command>, never the value itself`);
      }
      checkNoLiteralSecrets(v, `${path}.${k}`);
    }
  }
}
