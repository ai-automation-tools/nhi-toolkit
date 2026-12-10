// The Agent Security Suite's agent inventory format, schema v0.1 and the v0.2 draft
// (schema/). v0.2's additions are all optional. Only what the analyzers read is typed closely.

export type Severity = "critical" | "high" | "medium" | "low" | "info";
export type Access = "read" | "write" | "admin" | "execute" | "other";
export type Timestamp = string | null;

export interface Grant {
  id: string;
  resource: string;
  permission: string;
  access?: Access;
  grantedAt?: Timestamp;
  grantedBy?: string;
  lastUsedAt?: Timestamp;
  usageKnown?: boolean;
  observationDays?: number;
}

export interface Credential {
  id: string;
  type: "api-key" | "oauth-token" | "personal-access-token" | "access-key" | "certificate" | "ssh-key" | "password" | "session" | "other";
  fingerprint?: string;
  location?: "env-file" | "os-keychain" | "vault" | "config-file" | "ci-secret" | "platform" | "unknown";
  createdAt?: Timestamp;
  expiresAt?: Timestamp;
  rotatedAt?: Timestamp;
  lastUsedAt?: Timestamp;
  revokedAt?: Timestamp;
  lastVerifiedDeadAt?: Timestamp;
  /** v0.2 */
  managedBy?: string;
  /** v0.2: a non-secret path, never the secret. */
  vaultRef?: string;
  /** v0.2 */
  rotationPolicy?: string;
}

/** v0.2: how well a source records use. */
export type UsageLevel = "per-grant" | "per-identity" | "proxy" | "none";
export type LinkRel = "same-as" | "vaulted-by" | "governed-by" | "used-by";

/** v0.2: where a record came from. */
export interface SourceRef {
  instance: string;
  connector: string;
  nativeId?: string;
  syncedAt?: Timestamp;
}

/** v0.2: one source sync a document holds. */
export interface Sync {
  instance: string;
  connector: string;
  mode?: "file" | "live";
  startedAt: string;
  dataTime?: Timestamp;
  complete: boolean;
  counts?: { identities?: number; grants?: number; credentials?: number };
  error?: string | null;
}

export interface Owner {
  name?: string;
  email?: string;
  team?: string;
  verifiedAt?: Timestamp;
  /** v0.2: false when the source says the owner's own account is disabled (a leaver). */
  active?: boolean;
}

export interface Identity {
  id: string;
  kind: string;
  platform: string;
  displayName: string;
  owner?: Owner | null;
  status: string;
  createdAt?: Timestamp;
  lastUsedAt?: Timestamp;
  retiredAt?: Timestamp;
  credentials?: Credential[];
  grants?: Grant[];
  tools?: unknown[];
  tags?: string[];
  /** v0.2 */
  source?: SourceRef;
  /** v0.2 */
  correlationKeys?: string[];
  /** v0.2 */
  links?: { rel: LinkRel; target: string }[];
  /** v0.2 */
  provenance?: { field: string; source: string }[];
  /** v0.2 */
  usageLevel?: UsageLevel;
}

export interface Finding {
  id: string;
  identityId: string;
  ruleId: string;
  severity: Severity;
  title: string;
  evidence?: string;
  remediation?: string;
  status?: "open" | "accepted-risk" | "fixed" | "false-positive";
  references?: string[];
  /** v0.2: OWASP NHI Top 10 (2025) categories, "NHI1" to "NHI10". */
  owaspNhi?: string[];
}

export interface Inventory {
  schemaVersion: "0.1" | "0.2";
  generatedAt: string;
  producer: { name: string; version: string; url?: string };
  identities: Identity[];
  findings?: Finding[];
  /** v0.2 */
  syncs?: Sync[];
  x?: Record<string, unknown>;
}

/** A file's name and contents. Core and the analyzers' engines never touch the file system (ADR-001). */
export interface InputFile {
  name: string;
  content: string;
}
