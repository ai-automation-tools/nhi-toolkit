// Every source the hub can sync, by connector id: the core mapper that reads its pages and the
// best usage grade the source can give (ADR-002), and, for a connector that can pull live, how.
import { awsMapper, beyondtrustMapper, csvMapper, cyberarkMapper, delineaMapper, entraMapper, gcpMapper, githubMapper, kubernetesMapper, oktaMapper, oneIdentityManagerMapper, safeguardMapper, sailpointMapper, salesforceMapper, scimMapper, slackMapper, vaultMapper, workspaceMapper, type Mapper, type UsageLevel } from "@nhi-toolkit/core";
import { awsLive } from "./aws-live.ts";
import { beyondtrustLive } from "./beyondtrust-live.ts";
import { cyberarkLive } from "./cyberark-live.ts";
import { delineaLive } from "./delinea-live.ts";
import { entraLive } from "./entra-live.ts";
import { gcpLive } from "./gcp-live.ts";
import { githubLive } from "./github-live.ts";
import { kubernetesLive } from "./kubernetes-live.ts";
import { oktaLive } from "./okta-live.ts";
import { safeguardLive } from "./safeguard-live.ts";
import { sailpointLive } from "./sailpoint-live.ts";
import { salesforceLive } from "./salesforce-live.ts";
import { slackLive } from "./slack-live.ts";
import { vaultLive } from "./vault-live.ts";
import { workspaceLive } from "./workspace-live.ts";
import type { LiveSource } from "./live.ts";

export interface Connector {
  id: string;
  mapper: Mapper;
  /** The ceiling; a record the mapper grades lower keeps its own. */
  usage: UsageLevel;
  /** Absent: file mode only. */
  live?: LiveSource;
}

export const CONNECTORS: Record<string, Connector> = {
  aws: { id: "aws", mapper: awsMapper, usage: "per-grant", live: awsLive },
  // Entra records sign-ins per app, not per permission.
  entra: { id: "entra", mapper: entraMapper, usage: "per-identity", live: entraLive },
  // Policy Analyzer records last authentication per service account and key, by the day.
  gcp: { id: "gcp", mapper: gcpMapper, usage: "per-identity", live: gcpLive },
  // Tokens and SSO credentials carry their last use; a deploy key, its one grant's.
  github: { id: "github", mapper: githubMapper, usage: "per-grant", live: githubLive },
  // Reports token activity gives each app's last call, not which scope it used.
  "google-workspace": { id: "google-workspace", mapper: workspaceMapper, usage: "per-identity", live: workspaceLive },
  // Legacy token Secrets carry the day they were last used; projected tokens nothing.
  kubernetes: { id: "kubernetes", mapper: kubernetesMapper, usage: "none", live: kubernetesLive },
  okta: { id: "okta", mapper: oktaMapper, usage: "per-grant", live: oktaLive },
  // Slack keeps no last use for an app or a bot token.
  // File mode only: the Application Server keeps its session in a cookie the docs don't name.
  "one-identity-manager": { id: "one-identity-manager", mapper: oneIdentityManagerMapper, usage: "per-identity" },
  // Last login per user, last token use per app.
  salesforce: { id: "salesforce", mapper: salesforceMapper, usage: "per-identity", live: salesforceLive },
  slack: { id: "slack", mapper: slackMapper, usage: "none", live: slackLive },
  // The csv mapper grades each record from what its csv-map.json maps.
  csv: { id: "csv", mapper: csvMapper, usage: "none" },
  scim: { id: "scim", mapper: scimMapper, usage: "none" },
  safeguard: { id: "safeguard", mapper: safeguardMapper, usage: "none", live: safeguardLive },
  // The Accounts list records no check-out; activities would, and aren't read.
  cyberark: { id: "cyberark", mapper: cyberarkMapper, usage: "none", live: cyberarkLive },
  // Managed-account lists record no request or release.
  beyondtrust: { id: "beyondtrust", mapper: beyondtrustMapper, usage: "none", live: beyondtrustLive },
  // Secret summaries record no check-out by anyone else; per-secret audits would, and aren't read.
  delinea: { id: "delinea", mapper: delineaMapper, usage: "none", live: delineaLive },
  // ISC's account list keeps no record of use; account usage insights need a manage scope.
  sailpoint: { id: "sailpoint", mapper: sailpointMapper, usage: "none", live: sailpointLive },
  // Entities and AppRole secret IDs carry no record of use.
  vault: { id: "vault", mapper: vaultMapper, usage: "none", live: vaultLive },
};
