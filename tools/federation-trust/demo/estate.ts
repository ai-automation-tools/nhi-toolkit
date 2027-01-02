// The demo's fictional estate, as the AWS mapper reads it: two roles whose trust is too wide, one
// that any AWS principal can assume, and one pinned to a single environment that shows clean.
import { awsMapper, type Inventory } from "@nhi-toolkit/core";

const GH = "token.actions.githubusercontent.com";
const web = (condition: object) => ({ Statement: [{ Effect: "Allow", Action: "sts:AssumeRoleWithWebIdentity", Principal: { Federated: `arn:aws:iam::123456789012:oidc-provider/${GH}` }, Condition: condition }] });
const role = (name: string, trust: object, action: string) => ({
  Arn: `arn:aws:iam::123456789012:role/${name}`, Path: "/", RoleName: name, AssumeRolePolicyDocument: trust,
  RolePolicyList: [{ PolicyName: `${name}-policy`, PolicyDocument: { Statement: [{ Effect: "Allow", Action: action, Resource: "*" }] } }],
});

const page = { RoleDetailList: [
  role("deploy-prod", web({ StringLike: { [`${GH}:sub`]: "repo:example-org/*" } }), "*"),
  role("report-upload", web({ StringEquals: { [`${GH}:aud`]: "sts.amazonaws.com" } }), "s3:PutObject"),
  role("legacy-export", { Statement: [{ Effect: "Allow", Action: "sts:AssumeRole", Principal: { AWS: "*" } }] }, "s3:GetObject"),
  role("site-release", web({ StringEquals: { [`${GH}:sub`]: "repo:example-org/site:environment:production" } }), "s3:PutObject"),
] };

export const estate: Inventory = {
  schemaVersion: "0.2",
  generatedAt: "2027-01-01T00:00:00Z",
  producer: { name: "federation-trust-demo", version: "0" },
  identities: awsMapper.parse([{ name: "authorization-details.json", content: JSON.stringify(page) }]),
};
