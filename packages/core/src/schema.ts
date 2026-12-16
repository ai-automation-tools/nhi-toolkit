// The suite's one validator for its one copy of the inventory schema (schema/). It covers
// exactly the JSON Schema keywords that schema uses (tests/schema.test.ts fails if a new one
// appears), so no tool needs a runtime dependency and the demos run it unbundled in the browser.
// Messages name paths and what the schema wants, never the value, so a pasted secret can't leak.
import schema from "../schema/agent-inventory.schema.json" with { type: "json" };
import schemaV02 from "../schema/agent-inventory-v0.2.schema.json" with { type: "json" };

type Node = Record<string, unknown>;

export interface SchemaError {
  /** JSON pointer into the document, "" for the root. */
  instancePath: string;
  /** JSON pointer into the schema, e.g. "#/$defs/grant/properties/access/enum". */
  schemaPath: string;
  message: string;
  /** For a `required` error, the missing property; instancePath is its parent. */
  property?: string;
}

/** v0.1, the published schema. */
export const INVENTORY_SCHEMA: Node = schema;
/** v0.2, published 2026-12-10: v0.1 plus optional multi-source fields. */
export const INVENTORY_SCHEMA_V02: Node = schemaV02;
/** Every schemaVersion a reader accepts, oldest first. */
export const SCHEMA_VERSIONS = ["0.1", "0.2"] as const;
export type SchemaVersion = (typeof SCHEMA_VERSIONS)[number];
const SCHEMAS: Record<SchemaVersion, Node> = { "0.1": schema, "0.2": schemaV02 };

/** Keywords the validator enforces, plus annotations it may ignore. */
export const SUPPORTED_KEYWORDS = new Set([
  "type", "const", "enum", "pattern", "format", "minimum", "required", "properties",
  "additionalProperties", "items", "$ref", "$defs",
  "$schema", "$id", "title", "description", "examples", "default",
]);

const FORMATS: Record<string, (v: string) => boolean> = {
  "date-time": (v) =>
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/i.test(v) && !Number.isNaN(Date.parse(v)),
  // A dot inside the domain, checked without a second `[^\s@]+` that backtracks quadratically on a long dotted string.
  email: (v) => /^[^\s@]+@[^\s@]+$/.test(v) && v.slice(v.indexOf("@") + 2, -1).includes("."),
  uri: (v) => {
    try {
      new URL(v);
      return true;
    } catch {
      return false;
    }
  },
};

const isObject = (v: unknown): v is Node => typeof v === "object" && v !== null && !Array.isArray(v);

function isType(v: unknown, t: string): boolean {
  switch (t) {
    case "null": return v === null;
    case "array": return Array.isArray(v);
    case "object": return isObject(v);
    case "integer": return Number.isInteger(v);
    case "number": return typeof v === "number" && Number.isFinite(v);
    default: return typeof v === t;
  }
}

const escape = (key: string) => key.replace(/~/g, "~0").replace(/\//g, "~1");

function resolve(root: Node, ref: string): Node {
  let node: unknown = root;
  for (const part of ref.replace(/^#\//, "").split("/")) {
    node = (node as Node)[part.replace(/~1/g, "/").replace(/~0/g, "~")];
  }
  if (!isObject(node)) throw new Error(`Unresolvable $ref ${ref}`);
  return node;
}

function check(root: Node, node: Node, v: unknown, ip: string, sp: string): SchemaError | null {
  const fail = (keyword: string, message: string): SchemaError => ({
    instancePath: ip, schemaPath: `${sp}/${keyword}`, message,
  });
  if (typeof node.$ref === "string") return check(root, resolve(root, node.$ref), v, ip, node.$ref);

  if (node.type !== undefined) {
    const types = Array.isArray(node.type) ? (node.type as string[]) : [node.type as string];
    if (!types.some((t) => isType(v, t))) return fail("type", `must be ${types.join(" or ")}`);
  }
  if ("const" in node && v !== node.const) return fail("const", `must be ${JSON.stringify(node.const)}`);
  if (Array.isArray(node.enum) && !node.enum.includes(v)) {
    return fail("enum", `must be one of: ${node.enum.join(", ")}`);
  }
  if (typeof v === "string") {
    if (typeof node.pattern === "string" && !new RegExp(node.pattern, "u").test(v)) {
      return fail("pattern", `must match ${node.pattern}`);
    }
    if (typeof node.format === "string" && FORMATS[node.format] && !FORMATS[node.format](v)) {
      return fail("format", `must be a valid ${node.format}`);
    }
  }
  if (typeof v === "number" && typeof node.minimum === "number" && v < node.minimum) {
    return fail("minimum", `must be at least ${node.minimum}`);
  }
  if (isObject(v)) {
    for (const key of (node.required as string[] | undefined) ?? []) {
      if (!Object.hasOwn(v, key)) return { ...fail("required", `missing required property "${key}"`), property: key };
    }
    const props = (node.properties as Node | undefined) ?? {};
    for (const key of Object.keys(v)) {
      const childIp = `${ip}/${escape(key)}`;
      if (Object.hasOwn(props, key)) {
        const err = check(root, props[key] as Node, v[key], childIp, `${sp}/properties/${escape(key)}`);
        if (err) return err;
      } else if (node.additionalProperties === false) {
        return { instancePath: childIp, schemaPath: `${sp}/additionalProperties`, message: `unknown property "${key}"` };
      }
    }
  }
  if (Array.isArray(v) && isObject(node.items)) {
    for (let i = 0; i < v.length; i++) {
      const err = check(root, node.items, v[i], `${ip}/${i}`, `${sp}/items`);
      if (err) return err;
    }
  }
  return null;
}

/**
 * The first schema error in `doc`, or null when it is a valid inventory. The document's own
 * schemaVersion picks the schema; anything but "0.2" is checked against v0.1, whose error names
 * the version it wants.
 */
export function validateInventory(doc: unknown): SchemaError | null {
  const root = SCHEMAS[schemaVersionOf(doc) ?? "0.1"];
  return check(root, root, doc, "", "#");
}

/** The document's schemaVersion when it is one this validator knows, else null. */
export function schemaVersionOf(doc: unknown): SchemaVersion | null {
  const v = typeof doc === "object" && doc !== null ? (doc as { schemaVersion?: unknown }).schemaVersion : undefined;
  return (SCHEMA_VERSIONS as readonly unknown[]).includes(v) ? (v as SchemaVersion) : null;
}

/** "<pointer> <problem> (schema <schema path>)", as Scope Drift Trimmer reports it. */
export function formatSchemaError(e: SchemaError): string {
  return `${e.instancePath || "/"} ${e.message} (schema ${e.schemaPath})`;
}

/** "inventory.identities[0].id must match …", as GhostGrant reports it. */
export function describeSchemaError(e: SchemaError, root = "inventory"): string {
  const path = root + e.instancePath.split("/").slice(1)
    .map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"))
    .map((p) => (/^\d+$/.test(p) ? `[${p}]` : `.${p}`)).join("");
  if (e.property !== undefined) return `${path}.${e.property} is required`;
  if (e.schemaPath.endsWith("/additionalProperties")) return `${path} is not allowed`;
  return `${path} ${e.message}`;
}
