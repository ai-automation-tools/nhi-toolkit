// Every source the hub can sync, by connector id: the core mapper that reads its pages and the
// best usage grade the source can give (ADR-002). File mode only so far; a live `pull` joins
// each connector with packages/hub's HTTP client.
import { awsMapper, csvMapper, entraMapper, oktaMapper, scimMapper, type Mapper, type UsageLevel } from "@nhi-toolkit/core";

export interface Connector {
  id: string;
  mapper: Mapper;
  /** The ceiling; a record the mapper grades lower keeps its own. */
  usage: UsageLevel;
}

export const CONNECTORS: Record<string, Connector> = {
  aws: { id: "aws", mapper: awsMapper, usage: "per-grant" },
  // Entra records sign-ins per app, not per permission.
  entra: { id: "entra", mapper: entraMapper, usage: "per-identity" },
  okta: { id: "okta", mapper: oktaMapper, usage: "per-grant" },
  // The csv mapper grades each record from what its csv-map.json maps.
  csv: { id: "csv", mapper: csvMapper, usage: "none" },
  scim: { id: "scim", mapper: scimMapper, usage: "none" },
};
