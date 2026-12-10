// The current view: the newest snapshot of every instance, as one inventory. Records are linked
// across sources, never merged (ADR-002): a concatenation, plus links between records that share
// an exact correlation key.
import { formatSchemaError, InventoryError, linkIdentities, validateInventory, type Identity, type Inventory, type SourceNotes } from "@nhi-toolkit/core";
import { instances, readSnapshot } from "./store.ts";
import { PRODUCER, REPO, VERSION } from "./version.ts";

export function currentView(home: string, now: Date, only?: readonly string[]): Inventory {
  const docs = instances(home).filter((i) => !only || only.includes(i)).map((i) => readSnapshot(home, i));
  // Notes from two instances that share an identity id keep the last one.
  const notes: SourceNotes = {};
  for (const d of docs) {
    for (const [k, v] of Object.entries(((d.x?.[PRODUCER] ?? {}) as { notes?: SourceNotes }).notes ?? {})) {
      Object.assign((notes as Record<string, object>)[k] ??= {}, v);
    }
  }
  const doc: Inventory = {
    schemaVersion: "0.2",
    generatedAt: now.toISOString(),
    producer: { name: PRODUCER, version: VERSION, url: REPO },
    identities: linkIdentities(docs.flatMap((d) => d.identities)),
    syncs: docs.flatMap((d) => d.syncs ?? []),
    ...(Object.keys(notes).length ? { x: { [PRODUCER]: { notes } } } : {}),
  };
  const err = validateInventory(doc);
  if (err) throw new InventoryError(`merged view failed schema validation: ${formatSchemaError(err)}`);
  return doc;
}

export type OwnerState = "none" | "unknown" | "known";
/** `owner: null` says there is none; an absent owner says nobody recorded one. */
export const ownerState = (i: Identity): OwnerState => (i.owner === null ? "none" : i.owner === undefined ? "unknown" : "known");

export interface Filter {
  kind?: string;
  platform?: string;
  status?: string;
  owner?: OwnerState;
  orphans?: boolean;
  text?: string;
}

export function filterIdentities(ids: Identity[], f: Filter): Identity[] {
  const text = f.text?.toLowerCase();
  return ids.filter((i) =>
    (!f.kind || i.kind === f.kind) &&
    (!f.platform || i.platform === f.platform) &&
    (!f.status || i.status === f.status) &&
    (!f.owner || ownerState(i) === f.owner) &&
    (!f.orphans || ownerState(i) !== "known") &&
    (!text || `${i.id} ${i.displayName}`.toLowerCase().includes(text)),
  );
}
