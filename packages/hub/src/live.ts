// Live sync: an instance's config from $NHI_HOME/config.json, its connector's pull through the
// read-only client, and the same mapper and snapshot as file mode (ADR-002: two modes, one mapper).
//
//   { "instances": { "entra:contoso": { "tenantId": "…", "clientId": "…", "clientSecret": "env:NHI_ENTRA_SECRET" } } }
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { InventoryError, readJson, type InputFile, type Inventory } from "@nhi-toolkit/core";
import { CONNECTORS, type Connector } from "./connectors.ts";
import { ReadOnlyClient, type ClientDeps, type HttpPolicy } from "./http.ts";
import { checkNoLiteralSecrets, resolveSecret, type SecretDeps } from "./secrets.ts";
import { parseInstance } from "./store.ts";
import { buildSnapshot } from "./sync.ts";

export type InstanceConfig = Record<string, unknown>;

/** What a connector needs to pull live. Its pages are the files its export recipe writes. */
export interface LiveSource {
  /** Checks the instance's config, naming a missing field, and returns its HTTP policy. */
  policy(config: InstanceConfig): HttpPolicy;
  /**
   * Fetches the pages. `secret` resolves an env:/cmd: reference at call time; `warn` reports a
   * page skipped; `now` ends any time window the pull asks for.
   */
  pull(client: ReadOnlyClient, config: InstanceConfig, secret: (ref: string) => Promise<string>, warn: (message: string) => void, now: Date): Promise<InputFile[]>;
}


export const CONFIG_FILE = "config.json";

export function loadInstanceConfig(home: string, instance: string): InstanceConfig {
  const path = join(home, CONFIG_FILE);
  if (!existsSync(path)) throw new InventoryError(`no ${path}; add "${instance}" under "instances" there, or pass --from <folder>`);
  const doc = readJson({ name: CONFIG_FILE, content: readFileSync(path, "utf8") });
  checkNoLiteralSecrets(doc, "config");
  const config = (doc as { instances?: Record<string, unknown> } | null)?.instances?.[instance];
  if (!config || typeof config !== "object" || Array.isArray(config)) throw new InventoryError(`${CONFIG_FILE} has no instance "${instance}"`);
  return config as InstanceConfig;
}

export interface LiveDeps extends ClientDeps, SecretDeps {
  connectors?: Record<string, Connector>;
}

/** Pulls one instance live and returns its snapshot; nothing is written here. */
export async function pullSnapshot(
  instance: string, config: InstanceConfig, now: Date, deps: LiveDeps = {},
): Promise<{ doc: Inventory; calls: number; warnings: string[] }> {
  const { connector: id } = parseInstance(instance);
  const connector = (deps.connectors ?? CONNECTORS)[id];
  if (!connector) throw new InventoryError(`no connector "${id}"`);
  if (!connector.live) throw new InventoryError(`the ${id} connector reads files only so far; pass --from <folder>`);
  const client = new ReadOnlyClient(connector.live.policy(config), deps);
  const warnings: string[] = [];
  const pages = await connector.live.pull(client, config, (ref) => resolveSecret(ref, deps), (m) => warnings.push(m), now);
  return { doc: buildSnapshot(instance, pages, now, "live", deps.connectors), calls: client.calls.length, warnings };
}
