// The sources the hub reads, as the suite homepage's sources grid draws them. Generated into
// registry/connectors.json (scripts/build-registry.ts); publish-registry.yml mirrors it to the site.
// A connector the hub registers without an entry here fails the tests.
import { CONNECTORS } from "./connectors.ts";

/** `verified`: run against a real tenant, not only built from the vendor's docs with fictional pages. */
export const LABELS: Record<string, { name: string; category: "cloud" | "directory" | "pam" | "iga" | "devops" | "file"; verified: boolean }> = {
  aws: { name: "AWS IAM", category: "cloud", verified: false },
  entra: { name: "Microsoft Entra ID", category: "directory", verified: false },
  gcp: { name: "Google Cloud", category: "cloud", verified: false },
  github: { name: "GitHub", category: "devops", verified: false },
  kubernetes: { name: "Kubernetes", category: "cloud", verified: false },
  okta: { name: "Okta", category: "directory", verified: false },
  "one-identity-manager": { name: "One Identity Manager", category: "iga", verified: false },
  salesforce: { name: "Salesforce", category: "devops", verified: false },
  slack: { name: "Slack", category: "devops", verified: false },
  "google-workspace": { name: "Google Workspace", category: "directory", verified: false },
  csv: { name: "CSV export", category: "file", verified: false },
  scim: { name: "SCIM 2.0", category: "iga", verified: false },
  safeguard: { name: "One Identity Safeguard", category: "pam", verified: false },
  cyberark: { name: "CyberArk Privilege Cloud", category: "pam", verified: false },
  beyondtrust: { name: "BeyondTrust Password Safe", category: "pam", verified: false },
  delinea: { name: "Delinea Secret Server", category: "pam", verified: false },
  sailpoint: { name: "SailPoint Identity Security Cloud", category: "iga", verified: false },
  vault: { name: "HashiCorp Vault", category: "pam", verified: false },
};

export function connectorCatalog() {
  return {
    catalogVersion: "1",
    connectors: Object.values(CONNECTORS).map((c) => {
      const l = LABELS[c.id];
      if (!l) throw new Error(`connector ${c.id} has no entry in catalog.ts LABELS`);
      return { id: c.id, name: l.name, category: l.category, modes: c.live ? ["file", "live"] : ["file"], usage: c.usage, verified: l.verified };
    }).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export const catalogJson = () => `${JSON.stringify(connectorCatalog(), null, 2)}\n`;
