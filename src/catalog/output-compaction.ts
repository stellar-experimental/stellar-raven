/**
 * Size rules for rendered operation types. The manifest keeps each upstream schema whole; these
 * rules only decide how much of one a search hit, a card, the super spec, or
 * `codemode.describe(id)` renders. None of them is specific to a service or an operation.
 */
import { jsonSchemaToType, type JsonSchema } from "./vendor/json-schema-types.ts";

/**
 * Output type blocks larger than this are stubbed to top-level field names in search hits
 * and the super spec; `codemode.describe(id)` renders the shape within `DESCRIBE_OUTPUT_MAX_CHARS`.
 */
export const COMPACT_OUTPUT_THRESHOLD = 2000;

export function isOversizedOutputBlock(renderedOutputBlock: string): boolean {
  return renderedOutputBlock.length > COMPACT_OUTPUT_THRESHOLD;
}

/**
 * A closed enum with more values than this is data (an ISO country list), not vocabulary. A
 * rendered type shows its value type and count instead of every value, and the catalog builder
 * does not harvest its values as keywords. The largest enum that renders whole today has 26 values.
 */
export const LARGE_ENUM_MIN_VALUES = 31;

/** The rendered output type `codemode.describe(id)` may carry before nested objects collapse. */
export const DESCRIBE_OUTPUT_MAX_CHARS = 10_000;

/**
 * The shallowest a described output type goes: the top-level fields and the fields of each row
 * (or of each top-level object), with their types. A script projects those, so they never collapse.
 */
const DESCRIBE_MIN_DEPTH = 2;
/** Field prose lengths tried, longest first, once a type has to be fitted. 0 drops field prose. */
const FITTED_DOC_CHARS = [100, 60, 0] as const;
const COLLAPSED_FIELD_NAMES = 24;
const ENUM_SAMPLE_VALUES = 3;

type Schema = Record<string, unknown>;

function isRecord(value: unknown): value is Schema {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isLargeClosedEnum(schema: unknown): boolean {
  return isRecord(schema) && Array.isArray(schema.enum) && schema.enum.length >= LARGE_ENUM_MIN_VALUES;
}

/**
 * Keep whole sentences inside `max` chars; fall back to a word boundary. Text
 * with no word boundary keeps its first character, as one whole code point.
 */
export function clipProse(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const sentenceEnd = Math.max(head.lastIndexOf(". "), head.lastIndexOf(".\n"));
  if (sentenceEnd >= max / 3) return head.slice(0, sentenceEnd + 1);
  const wordEnd = head.lastIndexOf(" ");
  const kept = wordEnd > 0 ? head.slice(0, wordEnd) : String.fromCodePoint(text.codePointAt(0)!);
  return `${kept.trimEnd()}…`;
}

const UNION_KEYS = ["anyOf", "oneOf", "allOf"] as const;

function hasRowItems(schema: unknown): boolean {
  return isRecord(schema) && schema.type === "array" && isRecord(schema.items) && isRecord(schema.items.properties);
}

/**
 * The top-level payload fields of an output schema. A root `anyOf`, `oneOf`, or `allOf` contributes
 * every branch's fields in first-seen order, so a schema written as "rows, or an empty answer" names
 * the fields of both. Where branches disagree about a field, the one that types its rows wins.
 */
export function outputSchemaProperties(schema: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const visit = (node: unknown, depth: number) => {
    if (!isRecord(node)) return;
    if (isRecord(node.properties)) {
      for (const [key, value] of Object.entries(node.properties)) {
        if (!(key in out) || (hasRowItems(value) && !hasRowItems(out[key]))) out[key] = value;
      }
    }
    if (depth >= 3) return;
    for (const union of UNION_KEYS) {
      const branches = node[union];
      if (Array.isArray(branches)) for (const branch of branches) visit(branch, depth + 1);
    }
  };
  visit(schema, 0);
  return out;
}

type RenderOptions = {
  /** Objects nested deeper than this collapse to their field names. The root object is level 1. */
  maxDepth?: number;
  /** Clip every field's prose to this many characters; 0 drops it. */
  docChars?: number;
};

function enumNote(values: readonly unknown[]): string {
  const sample = values.slice(0, ENUM_SAMPLE_VALUES).map((value) => JSON.stringify(value)).join(", ");
  return `One of ${values.length} values (${sample}, …); codemode.describe lists them in the schema.`;
}

function fieldsNote(names: readonly string[]): string {
  const shown = names.slice(0, COLLAPSED_FIELD_NAMES).join(", ");
  const more = names.length > COLLAPSED_FIELD_NAMES ? `, +${names.length - COLLAPSED_FIELD_NAMES} more` : "";
  return `Fields: ${shown}${more}.`;
}

function withNotes(schema: unknown, notes: readonly string[]): unknown {
  if (notes.length === 0 || !isRecord(schema)) return schema;
  const description = typeof schema.description === "string" ? schema.description : "";
  return { ...schema, description: [description, ...notes].filter(Boolean).join(" ") };
}

/**
 * Walk one schema node. `notes` collects what the walk removed, for the field that owns the node:
 * the renderer only writes prose above a field, so a removed enum or object is named there.
 * A node that needs no change is returned as it is, so an unaffected schema renders byte-identically.
 */
function renderNode(node: unknown, level: number, notes: string[], options: RenderOptions): unknown {
  if (Array.isArray(node)) {
    let changed = false;
    const mapped = node.map((item) => {
      const next = renderNode(item, level, notes, options);
      if (next !== item) changed = true;
      return next;
    });
    return changed ? mapped : node;
  }
  if (!isRecord(node)) return node;

  if (isLargeClosedEnum(node)) {
    const values = node.enum as unknown[];
    notes.push(enumNote(values));
    const { enum: _values, ...rest } = node;
    const kinds = new Set(values.map((value) => typeof value));
    const kind = kinds.size === 1 ? [...kinds][0] : undefined;
    return rest.type === undefined && (kind === "string" || kind === "number" || kind === "boolean")
      ? { ...rest, type: kind }
      : rest;
  }

  if (isRecord(node.properties) && options.maxDepth !== undefined && level > options.maxDepth) {
    notes.push(fieldsNote(Object.keys(node.properties)));
    return { type: "object", ...(node.nullable === true ? { nullable: true } : {}) };
  }

  let out: Schema | undefined;
  const set = (key: string, value: unknown) => {
    out ??= { ...node };
    out[key] = value;
  };

  if (isRecord(node.properties)) {
    let changed = false;
    const properties: Schema = {};
    for (const [key, value] of Object.entries(node.properties)) {
      const own: string[] = [];
      let next = renderNode(value, level + 1, own, options);
      if (options.docChars !== undefined && isRecord(next) && typeof next.description === "string") {
        if (options.docChars === 0) {
          const { description: _prose, ...rest } = next;
          next = rest;
        } else {
          const clipped = clipProse(next.description, options.docChars);
          if (clipped !== next.description) next = { ...next, description: clipped };
        }
      }
      next = withNotes(next, own);
      if (next !== value) changed = true;
      properties[key] = next;
    }
    if (changed) set("properties", properties);
  }

  // A tuple that also types every further item is a non-empty list of that item.
  if (Array.isArray(node.prefixItems) && isRecord(node.items)) {
    out ??= { ...node };
    delete out.prefixItems;
  }
  for (const key of ["items", "prefixItems", "additionalProperties", ...UNION_KEYS]) {
    const value = (out ?? node)[key];
    if (value === undefined || typeof value === "boolean") continue;
    const next = renderNode(value, level, notes, options);
    if (next !== value) set(key, next);
  }
  return out ?? node;
}

/**
 * The schema a type renderer should receive: large closed enums become their value type with a
 * count, and a tuple that also types its remaining items becomes a plain list.
 */
export function renderableSchema(schema: JsonSchema, options: RenderOptions = {}): JsonSchema {
  if (typeof schema === "boolean") return schema;
  return renderNode(schema, 1, [], options) as JsonSchema;
}

/** The output type block as search hits, the super spec, and `codemode.describe` measure it. */
export function renderOutputBlock(schema: JsonSchema, typeName: string): string {
  return jsonSchemaToType(renderableSchema(schema), typeName);
}

/**
 * A root union of object branches ("rows, or an empty answer") as one object: every branch's
 * fields, required only where every branch requires them. A fitted type uses it because a union
 * renders each shared field once per branch.
 */
function mergedRootUnion(schema: JsonSchema): JsonSchema {
  if (!isRecord(schema) || isRecord(schema.properties)) return schema;
  const branches = UNION_KEYS.flatMap((key) => (Array.isArray(schema[key]) ? (schema[key] as unknown[]) : []));
  if (branches.length === 0 || !branches.every((branch) => isRecord(branch) && isRecord(branch.properties))) {
    return schema;
  }
  const requiredLists = branches.map((branch) =>
    Array.isArray((branch as Schema).required) ? ((branch as Schema).required as unknown[]) : []
  );
  const required = requiredLists[0]!.filter((key) => requiredLists.every((list) => list.includes(key)));
  return {
    type: "object",
    properties: outputSchemaProperties(schema),
    ...(required.length > 0 ? { required } : {})
  } as JsonSchema;
}

export type FittedOutput = {
  /** The schema that was rendered: the upstream one, or a fitted copy of it. */
  schema: JsonSchema;
  block: string;
  /** Set when the type was fitted: the depth below which objects collapsed to their field names. */
  maxDepth?: number;
  /** Set when a root union was rendered as one object. */
  mergedUnion?: boolean;
};

/**
 * Fit an output type inside `maxChars` for `codemode.describe(id)`. A type that fits renders
 * whole. An oversized one renders a root union as one object, shortens field prose, and collapses
 * nested objects from the deepest level up; a collapsed object still lists its field names. The
 * top-level fields and each row's fields always keep their names and types, so the shallowest
 * fit can exceed `maxChars`.
 */
export function fitOutputSchema(
  schema: JsonSchema,
  typeName: string,
  maxChars: number = DESCRIBE_OUTPUT_MAX_CHARS
): FittedOutput {
  const whole = renderableSchema(schema);
  const wholeBlock = jsonSchemaToType(whole, typeName);
  if (wholeBlock.length <= maxChars) return { schema: whole, block: wholeBlock };
  const source = mergedRootUnion(schema);
  const mergedUnion = source !== schema;
  const attempt = (maxDepth: number, docChars: number): FittedOutput => {
    const candidate = renderableSchema(source, { maxDepth, docChars });
    return {
      schema: candidate,
      block: jsonSchemaToType(candidate, typeName),
      maxDepth,
      ...(mergedUnion ? { mergedUnion } : {})
    };
  };
  let fitted: FittedOutput | undefined;
  for (let maxDepth = 6; maxDepth > DESCRIBE_MIN_DEPTH; maxDepth--) {
    fitted = attempt(maxDepth, FITTED_DOC_CHARS[0]);
    if (fitted.block.length <= maxChars) return fitted;
  }
  for (const docChars of FITTED_DOC_CHARS) {
    fitted = attempt(DESCRIBE_MIN_DEPTH, docChars);
    if (fitted.block.length <= maxChars) return fitted;
  }
  return fitted!;
}
