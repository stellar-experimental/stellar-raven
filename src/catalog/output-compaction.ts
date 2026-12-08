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
/** Keys whose value maps field names to schemas or field lists, so a key named `description` there is a field. */
const FIELD_MAP_KEYS = new Set([
  "properties",
  "patternProperties",
  "$defs",
  "definitions",
  "dependentRequired",
  "dependentSchemas",
  "dependencies"
]);
/** Keys whose values are JSON literals, so nested `description` keys are data, not schema prose. */
const LITERAL_KEYS = new Set(["const", "enum", "default", "examples"]);

/**
 * A schema's shape as text: keys in a fixed order, schema-node prose left out while literal values
 * stay intact. Two schemas with the same text accept the same values.
 */
function shapeKey(value: unknown, mode: "schema" | "fieldMap" | "literal" = "schema"): string {
  if (Array.isArray(value)) {
    const childMode = mode === "literal" ? "literal" : "schema";
    return `[${value.map((item) => shapeKey(item, childMode)).join(",")}]`;
  }
  if (!isRecord(value)) return JSON.stringify(value) ?? "undefined";
  const keys = Object.keys(value)
    .filter((key) => mode !== "schema" || key !== "description")
    .sort();
  return `{${keys
    .map((key) => {
      const childMode =
        mode === "literal"
          ? "literal"
          : mode === "schema" && LITERAL_KEYS.has(key)
            ? "literal"
            : mode === "schema" && FIELD_MAP_KEYS.has(key)
              ? "fieldMap"
              : "schema";
      return `${JSON.stringify(key)}:${shapeKey(value[key], childMode)}`;
    })
    .join(",")}}`;
}

/** The schemas with distinct shapes, in first-seen order. */
function distinctShapes(schemas: readonly unknown[]): unknown[] {
  const seen = new Set<string>();
  return schemas.filter((schema) => {
    const key = shapeKey(schema);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function allowsNull(schema: Schema): boolean {
  return Array.isArray(schema.type) && schema.type.includes("null");
}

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

/**
 * The row field names under each top-level array field, from every branch of a root union. A
 * script can receive any branch, so a field that only one branch's rows carry is still listed.
 */
export function outputRowKeys(schema: unknown): Record<string, string[]> {
  const rows = new Map<string, Set<string>>();
  const visit = (node: unknown, depth: number) => {
    if (!isRecord(node)) return;
    if (isRecord(node.properties)) {
      for (const [key, value] of Object.entries(node.properties)) {
        if (!isRecord(value) || value.type !== "array" || !isRecord(value.items)) continue;
        const names = Object.keys(outputSchemaProperties(value.items));
        if (names.length === 0) continue;
        const known = rows.get(key) ?? new Set<string>();
        for (const name of names) known.add(name);
        rows.set(key, known);
      }
    }
    if (depth >= 3) return;
    for (const union of UNION_KEYS) {
      const branches = node[union];
      if (Array.isArray(branches)) for (const branch of branches) visit(branch, depth + 1);
    }
  };
  visit(schema, 0);
  return Object.fromEntries([...rows].map(([key, names]) => [key, [...names].sort()]));
}

type RenderOptions = {
  /** Objects nested deeper than this collapse to their field names. The root object is level 1. */
  maxDepth?: number;
  /** Clip every field's prose to this many characters; 0 drops it. */
  docChars?: number;
  /** Whether this schema is rendered for input (returned by default `describe`) or output (requires `{ includeOutputSchema: true }`). */
  schemaKind?: "input" | "output";
};

function enumNote(values: readonly unknown[], schemaKind: "input" | "output" = "output"): string {
  const sample = values.slice(0, ENUM_SAMPLE_VALUES).map((value) => JSON.stringify(value)).join(", ");
  return schemaKind === "input"
    ? `One of ${values.length} values (${sample}, …); codemode.describe(id) lists them in inputSchema.`
    : `One of ${values.length} values (${sample}, …); codemode.describe(id, { includeOutputSchema: true }) lists them in outputSchema.`;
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

/** A tuple that types every listed position exactly as it types the items after them. */
function isUniformTuple(node: Schema): boolean {
  if (!Array.isArray(node.prefixItems) || !isRecord(node.items)) return false;
  const rest = shapeKey(node.items);
  return node.prefixItems.every((item) => shapeKey(item) === rest);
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
    notes.push(enumNote(values, options.schemaKind));
    const { enum: _values, ...rest } = node;
    const kinds = new Set(values.map((value) => typeof value));
    const kind = kinds.size === 1 ? [...kinds][0] : undefined;
    return rest.type === undefined && (kind === "string" || kind === "number" || kind === "boolean")
      ? { ...rest, type: kind }
      : rest;
  }

  if (isRecord(node.properties) && options.maxDepth !== undefined && level > options.maxDepth) {
    notes.push(fieldsNote(Object.keys(node.properties)));
    // The collapsed object keeps its null arm in whichever dialect upstream wrote it.
    if (allowsNull(node)) return { type: ["object", "null"] };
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

  // A tuple whose every position has the type of its further items is a non-empty list of that
  // item. Any other tuple keeps its positions: `renderTypeBlock` writes the rest element.
  if (isUniformTuple(node)) {
    out ??= { ...node };
    delete out.prefixItems;
  }
  let oneOfChanged = false;
  let anyOfChanged = false;
  for (const key of ["items", "prefixItems", "additionalProperties", ...UNION_KEYS]) {
    const value = (out ?? node)[key];
    if (value === undefined || typeof value === "boolean") continue;
    const next = renderNode(value, level, notes, options);
    if (next !== value) {
      set(key, next);
      if (key === "oneOf") oneOfChanged = true;
      if (key === "anyOf") anyOfChanged = true;
    }
  }
  // Compaction only widens branches, so a changed `oneOf` can introduce overlapping arms (which
  // Ajv rejects when a value matches both). Deduplicate and widen to `anyOf` (or unwrap a single arm).
  if (out && oneOfChanged && Array.isArray(out.oneOf)) {
    const distinct = distinctShapes(out.oneOf);
    if (distinct.length === 1 && Object.keys(out).every((key) => key === "oneOf" || key === "description")) {
      const only = distinct[0];
      return isRecord(only) && typeof out.description === "string" && only.description === undefined
        ? { ...only, description: out.description }
        : only;
    }
    delete out.oneOf;
    if (Array.isArray(out.anyOf)) {
      const existingAllOf = Array.isArray(out.allOf) ? out.allOf : [];
      out.allOf = [...existingAllOf, { anyOf: distinct }];
    } else {
      out.anyOf = distinct;
      anyOfChanged = true;
    }
  }
  if (out && anyOfChanged && Array.isArray(out.anyOf)) {
    const distinct = distinctShapes(out.anyOf);
    if (distinct.length === 1 && isPlainAnyOf(out)) {
      const only = distinct[0];
      return isRecord(only) && typeof out.description === "string" && only.description === undefined
        ? { ...only, description: out.description }
        : only;
    }
    if (distinct.length !== out.anyOf.length) out.anyOf = distinct;
  }
  return out ?? node;
}

/**
 * The schema a type renderer should receive: large closed enums become their value type with a
 * count, and a tuple that types its remaining items as it types its positions becomes a plain list.
 */
export function renderableSchema(schema: JsonSchema, options: RenderOptions = {}): JsonSchema {
  if (typeof schema === "boolean") return schema;
  return renderNode(schema, 1, [], options) as JsonSchema;
}

const TUPLE_REST_MARK = "codemode-tuple-rest";

/** Choose a marker string guaranteed absent from `schemaText` so substitution never touches schema data. */
function freshMarker(seed: string, schemaText: string): string {
  let token = seed;
  let suffix = 0;
  while (schemaText.includes(token)) {
    suffix += 1;
    token = `${seed}-${suffix}`;
  }
  return token;
}

type RootDefs = { $defs?: Schema; definitions?: Schema };

function extractRootDefs(schema: Schema): RootDefs {
  const defs: RootDefs = {};
  if (isRecord(schema.$defs)) defs.$defs = schema.$defs;
  if (isRecord(schema.definitions)) defs.definitions = schema.definitions;
  return defs;
}

function withRootDefs(node: Schema, rootDefs: RootDefs): JsonSchema {
  if (!rootDefs.$defs && !rootDefs.definitions) return node as JsonSchema;
  return {
    ...node,
    ...(rootDefs.$defs
      ? { $defs: isRecord(node.$defs) ? { ...rootDefs.$defs, ...node.$defs } : rootDefs.$defs }
      : {}),
    ...(rootDefs.definitions
      ? { definitions: isRecord(node.definitions) ? { ...rootDefs.definitions, ...node.definitions } : rootDefs.definitions }
      : {})
  } as JsonSchema;
}

/** `T[]` for a type that is one term (a name or one object), `Array<T>` for a union or a literal. */
function listOf(type: string): string {
  const oneTerm =
    /^[\w$.]+(?:<[\w$., ]+>)?(?:\[\])*$/.test(type) ||
    type === "{}" ||
    // One rendered object: its only line that starts with a closing brace is its last.
    (type.startsWith("{\n") && type.endsWith("\n}") && !type.slice(0, -2).includes("\n}"));
  return oneTerm ? `${type}[]` : `Array<${type}>`;
}

type RendererContext = {
  restMark: string;
  rests: string[];
  rootDefs: RootDefs;
};

/**
 * A copy of `node` for the type renderer alone, covering three things the vendored renderer does
 * not read. It prints a tuple's listed positions and drops the type of the items after them, so
 * that type is rendered here into `rests` and a marker takes its place in the tuple. It renders a
 * `maxItems: 0` array (`items: false` or absent) as `unknown[]` unless given empty `prefixItems: []`,
 * so empty-list schemas get that marker here. And it reads an object's or a list's null arm only
 * from `nullable`, so a `type: [T, "null"]` node gets that flag.
 * The returned schema is never shown to a caller; an unaffected node is returned as it is.
 */
function forTypeRenderer(node: unknown, ctx: RendererContext): unknown {
  if (Array.isArray(node)) {
    let changed = false;
    const mapped = node.map((item) => {
      const next = forTypeRenderer(item, ctx);
      if (next !== item) changed = true;
      return next;
    });
    return changed ? mapped : node;
  }
  if (!isRecord(node)) return node;

  let out: Schema | undefined;
  const set = (key: string, value: unknown) => {
    out ??= { ...node };
    out[key] = value;
  };

  if (isRecord(node.properties)) {
    let changed = false;
    const properties: Schema = {};
    for (const [key, value] of Object.entries(node.properties)) {
      properties[key] = forTypeRenderer(value, ctx);
      if (properties[key] !== value) changed = true;
    }
    if (changed) set("properties", properties);
  }
  // The renderer never reads a tuple's `items`; that type is rendered below, on its own.
  const restItems =
    !isEmptyList(node) && Array.isArray(node.prefixItems) && node.prefixItems.length > 0 && isRecord(node.items)
      ? node.items
      : undefined;
  for (const key of ["items", "prefixItems", "additionalProperties", ...UNION_KEYS]) {
    const value = node[key];
    if (value === undefined || typeof value === "boolean" || (key === "items" && restItems !== undefined)) continue;
    const next = forTypeRenderer(value, ctx);
    if (next !== value) set(key, next);
  }
  if (restItems !== undefined) {
    ctx.rests.push(listOf(typeText(withRootDefs(restItems, ctx.rootDefs))));
    set("prefixItems", [...((out ?? node).prefixItems as unknown[]), { const: `${ctx.restMark}:${ctx.rests.length - 1}` }]);
  }

  const types = Array.isArray(node.type) ? (node.type as unknown[]) : [];
  const typed = types.filter((type) => type !== "null");
  if (
    (node.type === "array" || (types.length === 2 && typed.length === 1 && typed[0] === "array")) &&
    isEmptyList(node)
  ) {
    set("prefixItems", []);
  }
  if (
    types.length === 2 &&
    typed.length === 1 &&
    node.enum === undefined &&
    node.const === undefined &&
    ((typed[0] === "object" && isRecord(node.properties)) ||
      (typed[0] === "array" && (isRecord(node.items) || Array.isArray((out ?? node).prefixItems))))
  ) {
    set("type", typed[0]);
    set("nullable", true);
  }
  return out ?? node;
}

/** The type of one schema, with no declaration around it. */
function typeText(schema: JsonSchema): string {
  return renderTypeBlock(schema, "T").slice("type T = ".length);
}

/**
 * Render a type declaration. A tuple that types the items after its listed positions keeps them
 * as a rest element (`[string, ...number[]]`), union arrays render as `Array<...>`, and a nullable
 * object or list keeps `| null`.
 */
export function renderTypeBlock(schema: JsonSchema, typeName: string): string {
  if (typeof schema === "boolean") return jsonSchemaToType(schema, typeName);
  const schemaText = JSON.stringify(schema) ?? "";
  const ctx: RendererContext = {
    restMark: freshMarker(TUPLE_REST_MARK, schemaText),
    rests: [],
    rootDefs: extractRootDefs(schema as Schema)
  };
  const block = jsonSchemaToType(forTypeRenderer(schema, ctx) as JsonSchema, typeName);
  if (ctx.rests.length === 0) return block;
  const restRe = new RegExp(`"${ctx.restMark}:(\\d+)"`, "g");
  return block
    .split("\n")
    .map((line) => {
      const indent = line.slice(0, line.length - line.trimStart().length);
      return line.replace(restRe, (_mark, index: string) =>
        `...${ctx.rests[Number(index)]!.split("\n").join(`\n${indent}`)}`
      );
    })
    .join("\n");
}

/** The output type block as search hits, the super spec, and `codemode.describe` measure it. */
export function renderOutputBlock(schema: JsonSchema, typeName: string): string {
  return renderTypeBlock(renderableSchema(schema), typeName);
}

/** A list schema that admits only `[]`. */
function isEmptyList(schema: Schema): boolean {
  return schema.maxItems === 0 || (schema.items === false && Array.isArray(schema.prefixItems) && schema.prefixItems.length === 0);
}

/**
 * One list schema for branches that agree on their rows and differ only in how many they allow
 * (a rows branch with `minItems: 1` beside an empty branch with `maxItems: 0`). The bounds widen
 * to cover every branch. Branches with different rows have no single list schema.
 */
function mergedListSchema(schemas: readonly unknown[]): unknown {
  if (!schemas.every((schema) => isRecord(schema) && schema.type === "array")) return undefined;
  const lists = schemas as Schema[];
  const filled = lists.filter((list) => !isEmptyList(list));
  if (filled.length === 0) return lists[0];
  const unbounded = filled.map(({ minItems: _min, maxItems: _max, ...rest }) => rest);
  if (distinctShapes(unbounded).length !== 1) return undefined;
  const minItems = Math.min(
    ...lists.map((list) => (!isEmptyList(list) && typeof list.minItems === "number" ? list.minItems : 0))
  );
  const maxima = lists.map((list) => (isEmptyList(list) ? 0 : list.maxItems));
  const maxItems = maxima.every((max): max is number => typeof max === "number") ? Math.max(...maxima) : undefined;
  return {
    ...unbounded[0],
    ...(minItems > 0 ? { minItems } : {}),
    ...(maxItems !== undefined ? { maxItems } : {})
  };
}

function isPlainAnyOf(schema: unknown): schema is Schema & { anyOf: unknown[] } {
  return isRecord(schema) && Array.isArray(schema.anyOf) && Object.keys(schema).every((key) => key === "anyOf" || key === "description");
}

/**
 * One schema for a field that several branches of a root union declare. It accepts whatever any
 * branch accepts: equal shapes are one schema, lists that share their rows widen their bounds,
 * and anything else stays an `anyOf` of the distinct shapes.
 */
function mergedFieldSchema(schemas: readonly unknown[]): unknown {
  const distinct = distinctShapes(schemas);
  if (distinct.length === 1) return distinct[0];
  const list = mergedListSchema(distinct);
  if (list !== undefined) return list;
  const arms = distinctShapes(distinct.flatMap((schema) => (isPlainAnyOf(schema) ? schema.anyOf : [schema])));
  if (arms.length === 1) return arms[0];
  // A branch whose own `anyOf` already lists every arm is the merged schema, prose included.
  const covering = distinct.find((schema) => isPlainAnyOf(schema) && distinctShapes(schema.anyOf).length === arms.length);
  return covering ?? { anyOf: arms };
}

/**
 * A root union of object branches ("rows, or an empty answer") as one object: every branch's
 * fields, required only where every branch requires them. A fitted type uses it because a union
 * renders each shared field once per branch. A field's schema accepts what any branch accepts
 * for it (`mergedFieldSchema`), so the one object never rejects an answer upstream can send.
 */
function mergedRootUnion(schema: JsonSchema): JsonSchema {
  if (!isRecord(schema) || isRecord(schema.properties)) return schema;
  const activeUnions = UNION_KEYS.filter((key) => Array.isArray(schema[key]));
  const unionKey = activeUnions[0];
  if (!unionKey || activeUnions.length !== 1 || unionKey === "allOf") return schema;
  const branches = schema[unionKey] as unknown[];
  const flat = (branch: unknown): branch is Schema & { properties: Schema } =>
    isRecord(branch) && isRecord(branch.properties) && !UNION_KEYS.some((key) => Array.isArray(branch[key]));
  if (branches.length === 0 || !branches.every(flat)) return schema;
  const declared = new Map<string, unknown[]>();
  for (const branch of branches) {
    for (const [key, value] of Object.entries(branch.properties)) {
      declared.set(key, [...(declared.get(key) ?? []), value]);
    }
  }
  const requiredLists = branches.map((branch) => (Array.isArray(branch.required) ? (branch.required as unknown[]) : []));
  const required = requiredLists[0]!.filter((key) => requiredLists.every((list) => list.includes(key)));
  return {
    type: "object",
    properties: Object.fromEntries([...declared].map(([key, schemas]) => [key, mergedFieldSchema(schemas)])),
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
  const wholeBlock = renderTypeBlock(whole, typeName);
  if (wholeBlock.length <= maxChars) return { schema: whole, block: wholeBlock };
  const source = mergedRootUnion(schema);
  const mergedUnion = source !== schema;
  const attempt = (maxDepth: number, docChars: number): FittedOutput => {
    const candidate = renderableSchema(source, { maxDepth, docChars });
    return {
      schema: candidate,
      block: renderTypeBlock(candidate, typeName),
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
