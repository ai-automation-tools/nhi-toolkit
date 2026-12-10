// The mapper contract: a source's raw pages (an export file, or the same page a live connector
// fetched) in, schema identities out. One mapper per source serves both modes (ADR-002).
import type { Identity, InputFile } from "./types.ts";

/** IAM Access Analyzer's recommended policy step for an unused-access finding. */
export interface AwsRecommendation {
  action: string;
  existingPolicyId?: string;
  recommendedPolicy?: string;
}

/**
 * What a mapper read that schema v0.1 has no field for, keyed by identity id. Analyzers keep the
 * parts they use under their own `x` key. ponytail: schema v0.2's `source` and provenance fields
 * replace `sources`.
 */
export interface SourceNotes {
  /** The files each identity was read from, for evidence. */
  sources?: Record<string, string[]>;
  /** IAM Access Analyzer's recommended policy steps. */
  awsRecommendations?: Record<string, AwsRecommendation[]>;
  /** Okta `.manage` grant ids whose tokens were issued but no mapped write event was logged. */
  oktaReadOnly?: Record<string, string[]>;
}

export interface Mapper {
  name: string;
  /** Whether a parsed page is one this mapper reads. */
  accepts(doc: unknown): boolean;
  /** `asOf` ends the observation window; it defaults to now. */
  parse(files: InputFile[], asOf?: Date): Identity[];
  /** Source facts with no place in the schema yet. */
  notes?(files: InputFile[], asOf?: Date): SourceNotes;
  /** The times the pages themselves record for when their data was taken, as ISO 8601 UTC. */
  dataTimes?(files: InputFile[]): string[];
  /** Why the pages are not the whole source (e.g. a page missing), or null when they are. */
  missing?(files: InputFile[]): string | null;
}

/** The `x` key a multi-source inventory (the hub's snapshots and export) keeps mapper notes under, as `x[NOTES_KEY].notes`. */
export const NOTES_KEY = "nhi-hub";
