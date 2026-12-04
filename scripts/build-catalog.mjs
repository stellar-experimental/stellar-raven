#!/usr/bin/env node
/**
 * Deterministic builder for `catalog/manifest.json` (see ARCHITECTURE.md).
 * Reads inventory snapshots (`inventory/*.json`), authored specs (`specs/*.json`), and
 * `ecosystem-skills/MANIFEST.json`; fetches and hash-verifies pinned skill bodies via
 * `scripts/lib/skill-mirror.mjs`. Sorted ids/keys and input-derived `generatedAt` keep
 * repeated builds byte-identical. Shape is validated by `test/catalog.test.ts`.
 */
import { readFileSync, mkdirSync, statSync } from "node:fs";
import { join, dirname, resolve, relative, isAbsolute } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
// Loaded via native type stripping (Node >= 23.6) — the same way
// eval/run-routing.mjs imports src/catalog/search.ts. Still zero deps.
import { extractKeywords } from "../src/catalog/extract-keywords.ts";
import {
  extractRoutingExclusions,
  extractRoutingPhrases
} from "../src/catalog/extract-routing-phrases.ts";
import { tokenize } from "../src/catalog/vendor/search-scoring.ts";
import { canonicalRoutingToken } from "../src/catalog/scoring.ts";
import { isGenericAliasTrigger } from "../src/catalog/known-aliases.ts";
import { detailJoinKeys } from "../src/catalog/detail-relation.ts";
import { isLargeClosedEnum, outputSchemaProperties } from "../src/catalog/output-compaction.ts";
import { writeFileAtomic } from "./lib/shared.mjs";
import { loadSkillTexts, skillFileUrl } from "./lib/skill-mirror.mjs";
import { RETRIEVAL_PROFILES } from "./catalog-data/retrieval-profiles.mjs";
import { KNOWN_ALIAS_PACKS } from "./catalog-data/known-aliases.mjs";
import { CARD_CAVEATS, CARD_CAVEAT_MAX_CHARS } from "./catalog-data/card-caveats.mjs";

function guardedTokens(text) {
  assertNoNonExposedRefsInText(text, "operation keyword source");
  return tokenize(text);
}

export function guardedExtractKeywords(body, options) {
  assertNoNonExposedRefsInText(body, "keyword source");
  for (const text of options?.exclude ?? []) assertNoNonExposedRefsInText(text, "keyword exclusion source");
  return extractKeywords(body, options);
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_PATH = join(ROOT, "catalog", "manifest.json");

const readJson = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));

// Operation keywords (scoring.ts lever 4): harvest the vocabulary a caller can ask in — input
// property names and enum values, the top-level output fields, and docs page titles (never schema
// description prose) — dropping high-DF per-service boilerplate. The harvest is bounded (ADR-0013):
// a large closed enum is data, not vocabulary, and nested output fields describe rows, not intent.

/** Collect property names and enum values from an input schema subtree. */
function schemaTextParts(schema, out = []) {
  if (!schema || typeof schema !== "object") return out;
  if (Array.isArray(schema)) {
    for (const item of schema) schemaTextParts(item, out);
    return out;
  }
  for (const [key, value] of Object.entries(schema)) {
    if (key === "properties" && value && typeof value === "object" && !Array.isArray(value)) {
      for (const [prop, sub] of Object.entries(value)) {
        out.push(prop);
        schemaTextParts(sub, out);
      }
    } else if (key === "enum" && Array.isArray(value)) {
      if (isLargeClosedEnum(schema)) continue;
      for (const v of value) if (typeof v === "string") out.push(v);
    } else if (value && typeof value === "object") {
      schemaTextParts(value, out);
    }
  }
  return out;
}

/** The top-level output field names (every branch of a root union), and nothing below them. */
function outputTextParts(schema) {
  return Object.keys(outputSchemaProperties(schema));
}

/** Max fraction of a service's ops sharing a token before it is dropped as boilerplate. */
const OP_KEYWORD_MAX_DF = 0.3;

/**
 * Attach `keywords` to operation entries of one service, applying the per-service DF filter
 * across schema tokens and `extraBodiesById` (e.g. docs page titles).
 */
function attachOperationKeywords(entries, extraBodiesById = new Map(), { cap } = {}) {
  // An operation kept out of search is never scored: it takes no keywords and does not count
  // toward what its service's searchable operations share.
  const ops = entries.filter((e) => e.kind === "operation" && e.searchable !== false);
  const tokenSetById = new Map(
    ops.map((e) => [
      e.id,
      new Set(
        guardedTokens(
          [
            ...schemaTextParts(e.inputSchema),
            ...outputTextParts(e.outputSchema),
            ...(extraBodiesById.get(e.id) ?? [])
          ].join("\n")
        )
      )
    ])
  );
  const df = new Map();
  for (const set of tokenSetById.values()) {
    for (const t of set) df.set(t, (df.get(t) ?? 0) + 1);
  }
  const maxDf = Math.max(1, Math.floor(ops.length * OP_KEYWORD_MAX_DF));
  return entries.map((entry) => {
    const tokens = tokenSetById.get(entry.id);
    if (!tokens) return entry;
    const distinctive = [...tokens].filter((t) => (df.get(t) ?? 0) <= maxDf);
    const keywords = guardedExtractKeywords(distinctive.join(" "), {
      exclude: [
        entry.id,
        entry.service,
        entry.kind,
        entry.description,
        // A token already in routingKeywords must not ride both blends
        // (scoring.ts levers 4 + 7 are additive).
        ...(entry.routingKeywords ?? [])
      ],
      ...(cap !== undefined ? { cap } : {})
    });
    return keywords.length > 0 ? { ...entry, keywords } : entry;
  });
}

/**
 * Attach `routingKeywords` (scoring.ts lever 7) from upstream-curated routing vocabulary
 * without DF filtering (cross-op overlap is curated signal). Run before attachOperationKeywords
 * so the schema pass excludes these tokens.
 */
function attachRoutingKeywords(entries, bodiesById) {
  return entries.map((entry) => {
    const bodies = bodiesById.get(entry.id);
    if (!bodies || bodies.length === 0) return entry;
    // Cap at 256 (4x schema-keyword default) so broad ops keep curated terms while bounding manifest size.
    const routingKeywords = guardedExtractKeywords(bodies.join("\n"), {
      exclude: [entry.id, entry.service, entry.kind, entry.description],
      cap: 256
    });
    return routingKeywords.length > 0 ? { ...entry, routingKeywords } : entry;
  });
}

/**
 * Preserve each positive x-routing source string without changing scoring.
 * A multiword keywords item remains one phrase. Separate items never join.
 */
function attachRoutingPhrases(entries, sourcesById) {
  return entries.map((entry) => {
    const source = sourcesById.get(entry.id);
    if (!source) return entry;
    const routingPhrases = extractRoutingPhrases(source);
    const routingExclusions = extractRoutingExclusions(source.notFor ?? []);
    return routingPhrases.length > 0 || routingExclusions.length > 0
      ? {
          ...entry,
          ...(routingPhrases.length > 0 ? { routingPhrases } : {}),
          ...(routingExclusions.length > 0 ? { routingExclusions } : {})
        }
      : entry;
  });
}

/**
 * Attach receipt-backed entity aliases to exact catalog entries. The search
 * layer scores this field with the high-weight name field. Fail loudly when
 * an alias target disappears, or when two packs repeat an alias on one entry.
 */
export function attachKnownAliases(entries, packs = KNOWN_ALIAS_PACKS) {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const aliasesById = new Map();
  const triggersById = new Map();

  for (const pack of packs) {
    if (!Array.isArray(pack.provenance) || pack.provenance.length === 0) {
      throw new Error("known alias pack has no receipt provenance");
    }
    for (const receipt of pack.provenance) validateAliasReceipt(receipt);
    if (!Array.isArray(pack.aliases) || pack.aliases.length < 2) {
      throw new Error("known alias pack must contain at least two entity identities");
    }
    if (!Array.isArray(pack.triggers) || pack.triggers.length === 0) {
      throw new Error("known alias pack must contain at least one distinctive trigger");
    }
    for (const trigger of pack.triggers) {
      if (typeof trigger !== "string" || !trigger.trim()) {
        throw new Error("known alias pack contains an empty trigger");
      }
      if (isGenericAliasTrigger(trigger)) {
        throw new Error(
          `known alias trigger ${JSON.stringify(trigger)} is generic or a stopword`
        );
      }
    }
    if (!Array.isArray(pack.entryIds) || pack.entryIds.length === 0) {
      throw new Error("known alias pack must target at least one catalog entry");
    }
    for (const id of pack.entryIds ?? []) {
      if (!byId.has(id)) {
        throw new Error(`known alias pack references non-exposed catalog entry "${id}"`);
      }
      const aliases = aliasesById.get(id) ?? new Set();
      for (const alias of pack.aliases) {
        if (aliases.has(alias)) {
          throw new Error(`known alias pack repeats "${alias}" on catalog entry "${id}"`);
        }
        aliases.add(alias);
      }
      aliasesById.set(id, aliases);
      const triggers = triggersById.get(id) ?? new Set();
      for (const trigger of pack.triggers) triggers.add(trigger);
      triggersById.set(id, triggers);
    }
  }

  return entries.map((entry) => {
    const aliases = aliasesById.get(entry.id);
    return aliases
      ? { ...entry, knownAliases: [...aliases], knownAliasTriggers: [...triggersById.get(entry.id)] }
      : entry;
  });
}

function validateAliasReceipt(receipt) {
  if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) {
    throw new Error("known alias provenance must contain receipt objects");
  }
  const receiptPath = receipt.path;
  if (typeof receiptPath !== "string" || !receiptPath.trim() || isAbsolute(receiptPath)) {
    throw new Error("known alias provenance path must be repository-relative");
  }
  const absolutePath = resolve(ROOT, receiptPath);
  const fromRoot = relative(ROOT, absolutePath);
  if (!fromRoot || fromRoot.startsWith("..") || isAbsolute(fromRoot)) {
    throw new Error(
      `known alias provenance path escapes the repository: ${JSON.stringify(receiptPath)}`
    );
  }
  try {
    if (!statSync(absolutePath).isFile()) throw new Error("not a file");
  } catch {
    throw new Error(`known alias provenance file does not exist: ${JSON.stringify(receiptPath)}`);
  }
  try {
    execFileSync("git", ["ls-files", "--error-unmatch", "--", receiptPath], {
      cwd: ROOT,
      stdio: "ignore"
    });
  } catch {
    throw new Error(`known alias provenance file is not checked in: ${JSON.stringify(receiptPath)}`);
  }
  if (receipt.sha256 === undefined) {
    throw new Error(`known alias provenance requires SHA-256: ${JSON.stringify(receiptPath)}`);
  }
  if (typeof receipt.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(receipt.sha256)) {
    throw new Error(
      `known alias provenance has an invalid SHA-256: ${JSON.stringify(receiptPath)}`
    );
  }
  const actual = createHash("sha256").update(readFileSync(absolutePath)).digest("hex");
  if (actual !== receipt.sha256) {
    throw new Error(`known alias provenance SHA-256 does not match: ${JSON.stringify(receiptPath)}`);
  }
}

/**
 * Per-operation page-title bodies for stellarDocs: titles from
 * inventory/stellar-docs-titles.json scoped by each op's `mintlify.include`
 * path prefixes. Each matching path belongs to its longest prefix only. Whole-corpus
 * ops get none. Drop namespace words and repeated cross-service prose, while
 * preserving named topics and vocabulary in the owning service's descriptions.
 */
export function stellarDocsTitleExtras(entries, titlesSnapshot, catalogEntries) {
  const searchableEntries = catalogEntries.filter((entry) => entry.searchable !== false);
  const services = new Set(searchableEntries.map((entry) => entry.service));
  const namespaceTokens = new Set([...services].flatMap(guardedTokens).map(canonicalRoutingToken));
  const nameTokens = new Set(searchableEntries
    .flatMap((entry) => guardedTokens(entry.id.split(".").at(-1))).map(canonicalRoutingToken));
  const descriptionTokensByService = new Map();
  const entriesByServiceToken = new Map();
  const operationNamesByService = new Map();
  for (const entry of searchableEntries) {
    const descriptionTokens = descriptionTokensByService.get(entry.service) ?? new Set();
    for (const token of guardedTokens(entry.description).map(canonicalRoutingToken)) descriptionTokens.add(token);
    descriptionTokensByService.set(entry.service, descriptionTokens);
    const counts = entriesByServiceToken.get(entry.service) ?? new Map();
    const tokens = new Set(guardedTokens([
      entry.id, entry.service, entry.kind, entry.description,
      ...(entry.keywords ?? []), ...(entry.routingKeywords ?? [])
    ].join("\n")).map(canonicalRoutingToken));
    for (const token of tokens) {
      counts.set(token, (counts.get(token) ?? 0) + 1);
    }
    entriesByServiceToken.set(entry.service, counts);
    if (entry.kind === "operation") {
      const names = operationNamesByService.get(entry.service) ?? new Set();
      for (const token of guardedTokens(entry.id.split(".").at(-1)).map(canonicalRoutingToken)) {
        names.add(token);
      }
      operationNamesByService.set(entry.service, names);
    }
  }
  const ownerByPrefix = new Map();
  for (const entry of entries) {
    for (const prefix of entry.transport?.mintlify?.include ?? []) {
      // Meeting-note titles are dates and author pages; they carry no topic vocabulary.
      if (!prefix.startsWith("/docs/")) continue;
      const path = prefix.replace(/\/$/, "");
      const owner = ownerByPrefix.get(path);
      if (owner && owner !== entry.id) throw new Error(`ambiguous title prefix ${path}: ${owner}, ${entry.id}`);
      ownerByPrefix.set(path, entry.id);
    }
  }
  const prefixes = [...ownerByPrefix].map(([path, id]) => ({ path, id }))
    .sort((a, b) => b.path.length - a.path.length);
  const titlesById = new Map();
  for (const title of titlesSnapshot.titles) {
    const owner = prefixes.find((prefix) => title.path === prefix.path || title.path.startsWith(`${prefix.path}/`));
    if (!owner) continue;
    const titles = titlesById.get(owner.id) ?? [];
    titles.push(title.title);
    titlesById.set(owner.id, titles);
  }
  const out = new Map();
  for (const entry of entries) {
    const otherServices = [...services].filter((service) => service !== entry.service);
    const titles = titlesById.get(entry.id) ?? [];
    const distinctive = guardedTokens(titles.join("\n"))
      .filter((token) => {
        const canonical = canonicalRoutingToken(token);
        if (namespaceTokens.has(canonical)) return false;
        if (nameTokens.has(canonical)) return true;
        if (descriptionTokensByService.get(entry.service)?.has(canonical)) return true;
        // A single mention is not service-wide evidence. Require repeated
        // entries or an operation name in at least two independent services.
        // This remains stable when an unrelated service enters the catalog.
        return otherServices.filter((service) =>
            (entriesByServiceToken.get(service)?.get(canonical) ?? 0) > 1 ||
            operationNamesByService.get(service)?.has(canonical)).length < 2;
      });
    if (distinctive.length > 0) out.set(entry.id, [distinctive.join(" ")]);
  }
  return out;
}

// Build-time exposure drift guards (ADR-0003). Exclusion data lives in scripts/exposure.mjs;
// these checks fail loud when upstream inventories move out from under exact-match exclusions.

export function assertScoutExclusionsResolve(openapi) {
  const present = new Map();
  for (const [path, pathItem] of Object.entries(openapi.paths)) {
    for (const method of OPENAPI_OPERATION_METHODS) {
      if (pathItem[method]) present.set(`${method.toUpperCase()} ${path}`, pathItem[method].operationId);
    }
  }
  // A newly listed operation at any excluded path must match a reviewed
  // method. Optional exclusions may be absent from the accepted inventory.
  const excludedPaths = new Set([...EXCLUDED_SCOUT_OPS].map((signature) => signature.split(" ")[1]));
  const unreviewed = [...present.keys()].filter((signature) =>
    excludedPaths.has(signature.split(" ")[1]) && !EXCLUDED_SCOUT_OPS.has(signature));
  if (unreviewed.length > 0) {
    throw new Error(
      `Unreviewed Scout operation appeared at an excluded path: ${unreviewed.join(", ")}. ` +
        "Review its exposure before accepting the new method."
    );
  }
  const stale = [...EXCLUDED_SCOUT_OPERATIONS.keys()].filter((k) => !present.has(k));
  if (stale.length > 0) {
    throw new Error(
      `EXCLUDED_SCOUT_OPS no longer present in the scout OpenAPI: ${stale.join(", ")}. ` +
        `Upstream renamed or removed them — reconcile the exclusion list in build-catalog.mjs.`
    );
  }
  const renamed = [...EXCLUDED_SCOUT_OPERATIONS, ...OPTIONAL_EXCLUDED_SCOUT_OPERATIONS]
    .filter(([signature, name]) => present.has(signature) && present.get(signature) !== name);
  if (renamed.length > 0) {
    throw new Error(
      `Excluded Scout operation names changed: ${renamed.map(([signature]) => signature).join(", ")}. ` +
        "Reconcile EXCLUDED_SCOUT_OPERATIONS so bare-name guards follow the source contract."
    );
  }
  const newlyListed = [...SCOUT_PATHS_ABSENT_FROM_SPEC].filter((path) => path in openapi.paths);
  if (newlyListed.length > 0) {
    throw new Error(
      `Previously unlisted Scout paths appeared in OpenAPI: ${newlyListed.join(", ")}. ` +
        `Review their exposure and reconcile SCOUT_PATHS_ABSENT_FROM_SPEC.`
    );
  }
}

// Inverse gate: fail if upstream marks any non-excluded Scout op `x-side-effecting: true` (ADR-0003).
export function assertSideEffectingOpsExcluded(openapi, excluded = EXCLUDED_SCOUT_OPS) {
  for (const [path, pathItem] of Object.entries(openapi.paths ?? {})) {
    for (const method of HTTP_METHODS) {
      const op = pathItem[method];
      if (!op || op["x-side-effecting"] !== true) continue;
      const key = `${method.toUpperCase()} ${path}`;
      if (!excluded.has(key)) {
        throw new Error(
          `exposure gate: upstream marks "${key}" x-side-effecting but the exclusion data ` +
            `(scripts/exposure.mjs EXCLUDED_SCOUT_OPS) does not cover it. Decide the policy — ` +
            `exclude it, or expose it deliberately through the reviewed side-effect path — ` +
            `before the catalog can build (ADR-0003).`
        );
      }
    }
  }
}

/**
 * Fail closed on Lumenloop exposure drift (ADR-0013). The allowlist is exact names, so every way
 * the upstream surface can move under it stops the build: an admitted tool that left the keyless
 * catalog or is no longer a plain read, a new keyless tool nobody classified, an inventoried name
 * (a partner name-only stub included) that is neither admitted nor in the excluded names the text
 * guard scans for, and a tool whose spend classification changed.
 *
 * LUMENLOOP_ALLOWANCE_READ_OPS is kept in step with upstream's `spend` field (`"allowance"` for
 * listed reads, `"none"` for the rest; `"budget"`, `undefined`, or any unknown value fails the
 * build), so an upstream re-pricing or a new allowance-consuming tool stops the build until
 * someone reviews it. Nothing gates an allowance read at runtime and it costs no dollars: it
 * spends a shared daily allowance, and past the allowance upstream answers by words alone
 * (`words_only`), which the result footer and telemetry report.
 */
export function assertLumenloopExposureResolves(inv) {
  const fix = "reconcile the Lumenloop lists in scripts/exposure.mjs";
  for (const name of SEARCHABLE_FALSE_LUMENLOOP_OPS) {
    if (!ADMITTED_LUMENLOOP_OPS.has(name)) {
      throw new Error(`SEARCHABLE_FALSE_LUMENLOOP_OPS names "${name}", which is not admitted; ${fix}`);
    }
  }
  for (const name of LUMENLOOP_ALLOWANCE_READ_OPS) {
    if (!ADMITTED_LUMENLOOP_OPS.has(name)) {
      throw new Error(`LUMENLOOP_ALLOWANCE_READ_OPS names "${name}", which is not admitted; ${fix}`);
    }
  }
  for (const name of DEFERRED_LUMENLOOP_OPS) {
    if (ADMITTED_LUMENLOOP_OPS.has(name)) {
      throw new Error(`lumenloop tool "${name}" is both admitted and deferred; ${fix}`);
    }
  }

  const byName = new Map(inv.tools.map((tool) => [tool.name, tool]));
  for (const name of ADMITTED_LUMENLOOP_OPS) {
    const tool = byName.get(name);
    const expectedSpend = LUMENLOOP_ALLOWANCE_READ_OPS.has(name) ? "allowance" : "none";
    const openApiSpend = inv.openapi?.paths?.[`/tools/${name}`]?.post?.["x-spend"];
    const problem = !tool
      ? "is not in inventory/lumenloop.json (renamed or removed upstream?)"
      : tool.listed_in_public_catalog !== true
        ? "is not listed in the keyless public catalog"
        : tool.partner_stub === true
          ? "is a partner name-only stub"
          : tool.annotations?.readOnlyHint !== true
            ? "is not annotated readOnlyHint: true"
            : tool.async_flow != null
              ? "starts an async flow"
              : tool.spend !== expectedSpend
                ? `declares spend ${JSON.stringify(tool.spend)} upstream (expected ${JSON.stringify(expectedSpend)} per LUMENLOOP_ALLOWANCE_READ_OPS)`
                : openApiSpend !== expectedSpend
                  ? `declares OpenAPI x-spend ${JSON.stringify(openApiSpend)} upstream (expected ${JSON.stringify(expectedSpend)} per LUMENLOOP_ALLOWANCE_READ_OPS)`
                  : undefined;
    if (problem) throw new Error(`admitted lumenloop tool "${name}" ${problem}; ${fix}`);
  }
  for (const name of DEFERRED_LUMENLOOP_OPS) {
    if (byName.get(name)?.listed_in_public_catalog !== true) {
      throw new Error(`deferred lumenloop tool "${name}" is no longer in the keyless public catalog; ${fix}`);
    }
  }
  const unclassified = inv.tools
    .filter((tool) => tool.listed_in_public_catalog === true)
    .map((tool) => tool.name)
    .filter((name) => !ADMITTED_LUMENLOOP_OPS.has(name) && !DEFERRED_LUMENLOOP_OPS.has(name));
  if (unclassified.length > 0) {
    throw new Error(
      `keyless public lumenloop tools are neither admitted nor deferred: ${unclassified.join(", ")}. ` +
        `Decide each one (admit it, or defer it by name); ${fix}`
    );
  }
  // The emitted-text guard finds a non-exposed tool by name, and its names are
  // EXCLUDED_LUMENLOOP_OPS. A name that is in inventory and in neither list could be written into
  // emitted prose unseen, so it stops the build here: a private name-only stub counts.
  const unguarded = inv.tools
    .map((tool) => tool.name)
    .filter((name) => !ADMITTED_LUMENLOOP_OPS.has(name) && !EXCLUDED_LUMENLOOP_OPS.has(name));
  if (unguarded.length > 0) {
    throw new Error(
      `inventoried lumenloop tools are neither admitted nor excluded: ${unguarded.join(", ")}. ` +
        `Add each one to EXCLUDED_LUMENLOOP_OPS so the emitted-text guard scans for its name, or admit it; ${fix}`
    );
  }
}

// Description notes shared with build-super-spec.mjs — see that module for
// rationale (single source so manifest and in-sandbox spec cannot drift).
import {
  LUMENLOOP_DESCRIPTION_NOTES,
  LUMENLOOP_REFERENCE_NOTES,
  lumenloopContract,
  operationDescriptions,
  SCOUT_DESCRIPTION_NOTES,
  SCOUT_DESCRIPTION_SCRUBS,
  assertSkillDescriptionOverrideIdsResolve,
  scoutRefRewrites,
  rewriteScoutRefs,
  skillDescription,
  scrubScoutDescription,
  scrubNonExposedScoutSchemaRefs
} from "./description-notes.mjs";
import {
  ADMITTED_LUMENLOOP_OPS,
  DEFERRED_LUMENLOOP_OPS,
  EXCLUDED_LUMENLOOP_OPS,
  EXCLUDED_SCOUT_OPERATIONS,
  EXCLUDED_SCOUT_OPS,
  LUMENLOOP_ALLOWANCE_READ_OPS,
  OPTIONAL_EXCLUDED_SCOUT_OPERATIONS,
  SCOUT_PATHS_ABSENT_FROM_SPEC,
  SEARCHABLE_FALSE_LUMENLOOP_OPS,
  isLumenloopOpSearchable,
  lumenloopOpExcluded,
  scrubNonExposedRefs
} from "./exposure.mjs";
import { assertNoNonExposedRefsInText } from "./emitted-text-guard.mjs";
import { parseFrontmatter, plainText, slugify } from "./lib/skill-markdown.mjs";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Recursively sort object keys (arrays keep order) for stable output. */
function sortKeysDeep(value) {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = sortKeysDeep(value[key]);
    return out;
  }
  return value;
}

/** Resolve internal $refs against a root doc, inlining them (cycle-safe). */
function inlineRefs(schema, root, seen = new Set()) {
  if (Array.isArray(schema)) return schema.map((s) => inlineRefs(s, root, seen));
  if (!schema || typeof schema !== "object") return schema;
  if (typeof schema.$ref === "string") {
    const ref = schema.$ref;
    if (!ref.startsWith("#/") || seen.has(ref)) return { ...schema };
    let target = root;
    for (const seg of ref.slice(2).split("/")) {
      const key = seg.replace(/~1/g, "/").replace(/~0/g, "~");
      if (!target || typeof target !== "object") return { ...schema };
      target = target[key];
    }
    if (target === undefined) return { ...schema };
    return inlineRefs(target, root, new Set(seen).add(ref));
  }
  const out = {};
  for (const [key, value] of Object.entries(schema)) out[key] = inlineRefs(value, root, seen);
  return out;
}

/** First paragraph after `startIndex` in `lines` (skips blanks, stops at blank/heading). */
function firstParagraph(lines, startIndex) {
  let i = startIndex;
  while (i < lines.length && lines[i].trim() === "") i++;
  const para = [];
  while (i < lines.length && lines[i].trim() !== "" && !lines[i].startsWith("#")) {
    para.push(lines[i]);
    i++;
  }
  return plainText(para.join(" "));
}

// ---------------------------------------------------------------------------
// Lumenloop — one entry per admitted tool, under its upstream name (ADR-0013). Every
// other tool is filtered at build time; API-served `/v1/skills` metadata is never
// emitted (ADR-0003, ADR-0012).
// ---------------------------------------------------------------------------

function buildLumenloop(inv) {
  const entries = [];
  const origin = inv.source.base.replace(/\/v1$/, ""); // https://api.lumenloop.com
  const consumedNotes = new Set();
  const consumedReferenceNotes = new Set();

  for (const tool of inv.tools) {
    // Fail closed: only an admitted plain read passes. A partner name-only stub never does, and
    // assertLumenloopExposureResolves stops the build when an admitted name becomes one.
    if (lumenloopOpExcluded(tool)) continue;
    const contract = lumenloopContract(tool);
    if (contract.hasNote) consumedNotes.add(tool.name);
    if (contract.hasReferenceNote) consumedReferenceNotes.add(tool.name);
    entries.push({
      id: contract.id,
      service: "lumenloop",
      kind: "operation",
      description: contract.description,
      ...(contract.fullDescription !== undefined ? { fullDescription: contract.fullDescription } : {}),
      // Callable and describable by exact id, absent from ranked search.
      ...(isLumenloopOpSearchable(tool.name) ? {} : { searchable: false }),
      inputSchema: contract.inputSchema,
      outputSchema: contract.outputSchema,
      transport: { type: "http", method: "POST", path: `/v1/tools/${tool.name}`, base: origin },
      provenance: {
        source: inv.source.tools,
        fetchedAt: inv.fetchedAt,
        tier: tool.tier
      }
    });
  }

  // Fail loud on orphaned notes (mirrors the scout check below): notes are
  // exact-match data keyed on lumenloop tool names, so an upstream
  // rename/removal must break the build, not silently drop catalog guidance.
  for (const key of Object.keys(LUMENLOOP_DESCRIPTION_NOTES)) {
    if (!consumedNotes.has(key)) {
      throw new Error(
        `LUMENLOOP_DESCRIPTION_NOTES key "${key}" matched no exposed lumenloop tool name — orphaned note ` +
          `(upstream renamed/removed the tool, or it is now excluded?); update scripts/description-notes.mjs`
      );
    }
  }
  for (const key of Object.keys(LUMENLOOP_REFERENCE_NOTES)) {
    if (!consumedReferenceNotes.has(key)) {
      throw new Error(
        `LUMENLOOP_REFERENCE_NOTES key "${key}" matched no exposed lumenloop tool name — orphaned note ` +
          `(upstream renamed/removed the tool, or it is now excluded?); update scripts/description-notes.mjs`
      );
    }
  }

  return entries;
}

// ---------------------------------------------------------------------------
// Stellar Light / Scout — one entry per OpenAPI operation
// ---------------------------------------------------------------------------

const HTTP_METHODS = ["get", "post", "put", "patch", "delete"];
// Drift guards inspect every OpenAPI operation, including methods that the
// catalog builder does not emit. Keep the emitted-method set unchanged.
const OPENAPI_OPERATION_METHODS = [...HTTP_METHODS, "head", "options", "trace"];

function scoutInputSchema(op, pathItem, openapi) {
  const properties = {};
  const required = [];
  const parameters = [...(pathItem.parameters ?? []), ...(op.parameters ?? [])];
  for (const rawParam of parameters) {
    const param = inlineRefs(rawParam, openapi);
    if (!param?.name) continue;
    const schema = param.schema ? inlineRefs(param.schema, openapi) : { type: "string" };
    if (param.description && !schema.description) schema.description = param.description;
    properties[param.name] = schema;
    if (param.required) required.push(param.name);
  }
  const bodySchema = op.requestBody?.content?.["application/json"]?.schema;
  if (bodySchema) {
    const inlined = inlineRefs(bodySchema, openapi);
    if (inlined.type === "object" && inlined.properties) {
      for (const [name, schema] of Object.entries(inlined.properties)) {
        properties[name] = schema;
      }
      for (const name of inlined.required ?? []) required.push(name);
    } else {
      properties.body = inlined;
      required.push("body");
    }
  }
  if (Object.keys(properties).length === 0) return { type: "object", properties: {} };
  const schema = { type: "object", properties };
  if (required.length > 0) schema.required = [...new Set(required)].sort();
  return schema;
}

function scoutOutputSchema(op, openapi) {
  const schema = op.responses?.["200"]?.content?.["application/json"]?.schema;
  return schema ? inlineRefs(schema, openapi) : null;
}

export function buildScout(inv) {
  const entries = [];
  // Upstream `x-routing` vocabulary (purpose/useWhen/exampleQuestions/keywords) feeds
  // `routingKeywords` (scoring.ts lever 7), kept separate from description prose;
  // `notFor` stays outside positive routing and supplies negative exclusion clauses only.
  const routingExtras = new Map();
  const routingPhraseExtras = new Map();
  const openapi = inv.openapi;
  const base = openapi.servers?.[0]?.url ?? "https://stellarlight.xyz";
  const consumedNotes = new Set();
  // Rewrite raw REST paths / snake_case refs to callable scout.<op> names (see description-notes.mjs).
  const refPairs = scoutRefRewrites(openapi);

  for (const [path, pathItem] of Object.entries(openapi.paths)) {
    for (const method of HTTP_METHODS) {
      const op = pathItem[method];
      if (!op) continue;
      const httpMethod = method.toUpperCase();
      if (EXCLUDED_SCOUT_OPS.has(`${httpMethod} ${path}`)) continue;
      const opId = op.operationId ?? `${method}_${slugify(path)}`;
      const cleanFields = scrubScoutDescription(opId, op);
      const rawDescription = [cleanFields.summary, cleanFields.description]
        .filter(Boolean)
        .join(". ")
        .replace(/\.\.\s/g, ". ");
      // Scrub excluded-endpoint clauses BEFORE the rewrite (the rewrite never
      // mints names for excluded ops, so an unscrubbed clause would keep its
      // raw REST spelling — still a leak).
      const description = plainText(
        rewriteScoutRefs(rawDescription, refPairs)
      );
      const note = SCOUT_DESCRIPTION_NOTES[opId];
      if (note !== undefined) consumedNotes.add(opId);
      const routing = op["x-routing"];
      if (routing && typeof routing === "object") {
        const asStrings = (value) =>
          Array.isArray(value)
            ? value.filter((item) => typeof item === "string" && item.length > 0)
            : [];
        const source = {
          purpose: typeof routing.purpose === "string" ? [routing.purpose] : [],
          useWhen: asStrings(routing.useWhen),
          exampleQuestions: asStrings(routing.exampleQuestions),
          keywords: asStrings(routing.keywords),
          notFor: asStrings(routing.notFor)
        };
        for (const [field, texts] of Object.entries(source)) {
          for (const text of texts) {
            // Exclusions emit only the intent clause, as extractRoutingExclusions does.
            const emittedText = field === "notFor" ? text.split(/\s*->\s*/u, 1)[0] ?? "" : text;
            assertNoNonExposedRefsInText(emittedText, `scout.${opId} x-routing.${field}`);
          }
        }
        const parts = [
          ...source.purpose,
          ...source.useWhen,
          ...source.exampleQuestions,
          ...source.keywords
        ];
        if (parts.length > 0) {
          routingExtras.set(`scout.${opId}`, [parts.join("\n")]);
        }
        if (parts.length > 0 || source.notFor.length > 0) {
          routingPhraseExtras.set(`scout.${opId}`, source);
        }
      }
      const id = `scout.${opId}`;
      entries.push({
        id,
        service: "scout",
        kind: "operation",
        // The same two texts as a Lumenloop operation: a long upstream description is scored by
        // its opening sentence and note, and kept whole for `codemode.describe(id)`.
        ...operationDescriptions({ description: description || opId, note: note ? plainText(note) : undefined }),
        inputSchema: scrubNonExposedScoutSchemaRefs(scoutInputSchema(op, pathItem, openapi)),
        outputSchema: scrubNonExposedScoutSchemaRefs(scoutOutputSchema(op, openapi)),
        transport: { type: "http", method: httpMethod, path, base },
        provenance: {
          source: `${base}/api/openapi.json`,
          fetchedAt: inv.fetchedAt,
          openapiVersion: inv.openapiVersion
        }
      });
    }
  }
  // Fail loud on orphaned notes: the notes are exact-match data keyed on scout
  // operationIds, so an upstream rename/removal must break the build, not
  // silently drop catalog guidance.
  for (const key of Object.keys(SCOUT_DESCRIPTION_NOTES)) {
    if (!consumedNotes.has(key)) {
      throw new Error(
        `SCOUT_DESCRIPTION_NOTES key "${key}" matched no scout operationId — orphaned note ` +
          `(upstream renamed/removed the operation?); update scripts/description-notes.mjs`
      );
    }
  }
  // Same orphan guard for the scrubs: a scrub keyed on a renamed/removed/
  // excluded op would silently stop applying.
  const emittedScoutOps = new Set(entries.map((e) => e.id.slice("scout.".length)));
  for (const key of Object.keys(SCOUT_DESCRIPTION_SCRUBS)) {
    if (!emittedScoutOps.has(key)) {
      throw new Error(
        `SCOUT_DESCRIPTION_SCRUBS key "${key}" matched no exposed scout operationId — orphaned ` +
          `scrub (upstream renamed/removed the operation, or it is now excluded?); update ` +
          `scripts/description-notes.mjs`
      );
    }
  }
  return { entries, routingExtras, routingPhraseExtras };
}

// ---------------------------------------------------------------------------
// Stellar Docs (Mintlify) — 12 authored operations from specs/stellar-docs.json
// docs/stellar-docs.md defines the authored request mappings.
// ---------------------------------------------------------------------------

function buildStellarDocs(spec) {
  const { backend, catalogHints } = spec;
  return spec.operations.map((op) => ({
    id: op.id, // "stellarDocs.search_docs" etc — verbatim from the spec
    service: spec.service,
    kind: catalogHints.kind,
    description: op.returns ? `${op.description}\n\nReturns: ${op.returns}` : op.description,
    inputSchema: op.params, // spec params are already a JSON Schema object
    outputSchema: op.outputSchema ?? null,
    // Transport = shared backend block + this op's exact request mapping.
    // The adapter consumes `mintlify` (endpoint/include/exclude/conditional/
    // groupBy) as-is.
    transport: {
      type: "mintlify",
      apiBase: backend.apiBase,
      searchPath: backend.searchPath,
      pagePath: backend.pagePath,
      siteOrigin: backend.siteOrigin,
      apiKeyEnv: backend.apiKeyEnv,
      candidateWindow: backend.candidateWindow,
      attemptTimeoutsMs: backend.attemptTimeoutsMs,
      retry: backend.retry,
      constraints: backend.constraints,
      mintlify: op.mintlify
    },
    provenance: {
      source: catalogHints.provenanceSource,
      fetchedAt: spec.authoredAt,
      spec: "specs/stellar-docs.json",
      note: "authored spec-as-data operation, live-verified against the Mintlify API — not a fetched descriptor"
    }
  }));
}

// ---------------------------------------------------------------------------
// stellar.org — 2 authored operations from specs/stellar-org.json
// research/services/stellar-org-site.md records the measured contract.
// ---------------------------------------------------------------------------

function buildStellarOrg(spec) {
  const { backend } = spec;
  return spec.operations.map((op) => ({
    id: op.id,
    service: spec.service,
    kind: "operation",
    description: op.returns ? `${op.description}\n\nReturns: ${op.returns}` : op.description,
    inputSchema: op.params,
    outputSchema: op.outputSchema ?? null,
    // Descriptive only: src/adapters/stellar-org.ts fixes the origin and reads `endpoint`.
    transport: {
      type: "http",
      method: "GET",
      base: backend.origin,
      ...(op.endpoint === "search" ? { path: backend.searchPath } : {}),
      endpoint: op.endpoint,
      constraints: backend.constraints
    },
    provenance: {
      source: backend.origin,
      fetchedAt: spec.authoredAt,
      spec: "specs/stellar-org.json",
      note: "authored spec-as-data operation, live-verified against stellar.org"
    }
  }));
}

// ---------------------------------------------------------------------------
// Ecosystem skills mirror — skill + per-##-section + per-extra-file entries
// ---------------------------------------------------------------------------

function skillEntryBase(manifestSource, syncedAt) {
  return {
    service: "skills",
    inputSchema: null,
    outputSchema: null,
    provenance: {
      source: manifestSource.url,
      fetchedAt: syncedAt,
      commit: manifestSource.commit
    }
  };
}

// Exact exposed skill IDs with a deliberately narrow, query-independent role
// in a design-stage implementation review. Do not infer this from prose or
// from "any skill read": landscape/content skills are valuable but must not
// trigger the host's bounded prior-art composition cue.
export const BUILD_AUTHORITY_SKILL_ROLES = Object.freeze({
  "skills.stellar-dev.smart-contracts": ["contract"],
  "skills.stellar-dev.dapp": ["dapp", "sdk-integration"],
  "skills.stellar-dev.standards": ["protocol"],
  "skills.stellar-dev.data": ["infrastructure"]
});

// Fail loud if a build-authority skill ID disappears on upstream re-pin.
export function assertBuildAuthorityIdsResolve(entries) {
  const skillIds = new Set(entries.filter((e) => e.kind === "skill").map((e) => e.id));
  const stale = Object.keys(BUILD_AUTHORITY_SKILL_ROLES).filter((id) => !skillIds.has(id));
  if (stale.length > 0) {
    throw new Error(
      `BUILD_AUTHORITY_SKILL_ROLES names skills that no longer exist: ${stale.join(", ")}. ` +
        `An upstream re-pin renamed or removed them — reconcile the role map in build-catalog.mjs ` +
        `(move the role to the new id, or drop it) so a build-authority role cannot silently vanish.`
    );
  }
}

function buildSkills(manifest, texts, arm) {
  const entries = [];
  const syncedAt = manifest.synced_at;
  // Only arm A puts sections back in search; omit body-derived section keywords otherwise.
  const emitSectionKeywords = arm === "A";
  const loadedOf = (sourceId, skillName, filePath) => {
    const key = `${sourceId}/${skillName}/${filePath}`;
    const loaded = texts.get(key);
    if (loaded === undefined) {
      throw new Error(
        `skill file ${key} is listed in ecosystem-skills/MANIFEST.json but was not loaded — ` +
          `re-run the build (scripts/lib/skill-mirror.mjs fetches pinned files on demand)`
      );
    }
    return loaded;
  };
  const textOf = (sourceId, skillName, filePath) => loadedOf(sourceId, skillName, filePath).text;

  for (const source of manifest.sources) {
    for (const skill of source.skills) {
      const skillId = `skills.${source.id}.${skill.name}`;
      const skillFile = (skill.files ?? []).find((f) => f.path === "SKILL.md");
      if (!skillFile) {
        throw new Error(`skill ${source.id}/${skill.name} has no SKILL.md in MANIFEST.json`);
      }
      // Every entry names the immutable upstream location of its bytes plus
      // the pinned blob hash: that pair IS the transport (src/skills/store.ts
      // resolves it through src/skills/source.ts, which re-verifies the hash).
      const transportFor = (file) => ({
        type: "file",
        url: skillFileUrl(source, skill.name, file.path),
        // sha = git blob hash (provenance, ties bytes to the reviewed git
        // object); sha256 = the SECURITY digest the Worker verifies, because
        // SHA-1 has practical chosen-prefix collisions.
        sha: file.sha,
        sha256: loadedOf(source.id, skill.name, file.path).sha256
      });
      // Scrub non-exposed references BEFORE deriving descriptions and
      // headings. src/skills/source.ts applies the same scrub to every served
      // body, so search and skill.read agree.
      const raw = scrubNonExposedRefs(
        textOf(source.id, skill.name, "SKILL.md"),
        `${source.id}/${skill.name}/SKILL.md`
      );
      const { attrs, body } = parseFrontmatter(raw);
      const bodyLines = body.split("\n");

      // 1) the whole-skill entry
      entries.push({
        ...skillEntryBase(source, syncedAt),
        id: skillId,
        kind: "skill",
        description: skillDescription(
          skillId,
          attrs.description || firstParagraph(bodyLines, 0) || skill.name
        ),
        ...(BUILD_AUTHORITY_SKILL_ROLES[skillId]
          ? { buildAuthorityRoles: [...BUILD_AUTHORITY_SKILL_ROLES[skillId]] }
          : {}),
        transport: transportFor(skillFile)
      });

      // 2) one entry per `##` section of SKILL.md. The entry is an ADDRESS,
      // not a copy: heading + pinned location, no body excerpt. Sections are
      // out of search (below), so a description beyond the heading would be
      // upstream prose in a committed file that nothing reads.
      const usedSlugs = new Set();
      for (let i = 0; i < bodyLines.length; i++) {
        const line = bodyLines[i];
        if (!line.startsWith("## ")) continue;
        const heading = plainText(line.slice(3));
        let slug = slugify(heading);
        for (let n = 2; usedSlugs.has(slug); n++) slug = `${slugify(heading)}-${n}`;
        usedSlugs.add(slug);
        const sectionId = `${skillId}#${slug}`;
        let sectionEnd = i + 1;
        while (sectionEnd < bodyLines.length && !bodyLines[sectionEnd].startsWith("## ")) {
          sectionEnd++;
        }
        const keywords = emitSectionKeywords
          ? guardedExtractKeywords(bodyLines.slice(i + 1, sectionEnd).join("\n"), {
              exclude: [sectionId, heading, "skills", "skill-section"]
            })
          : [];
        entries.push({
          ...skillEntryBase(source, syncedAt),
          id: sectionId,
          kind: "skill-section",
          description: heading,
          ...(keywords.length > 0 ? { keywords } : {}),
          // Sections remain exposed for exact-id reads and navigation, but
          // ADR-0005 keeps them out of search.
          searchable: false,
          transport: { ...transportFor(skillFile), section: heading }
        });
      }

      // 3) each additional .md file treated like a section
      for (const file of skill.files ?? []) {
        if (file.path === "SKILL.md" || !file.path.endsWith(".md")) continue;
        const fileRaw = scrubNonExposedRefs(
          textOf(source.id, skill.name, file.path),
          `${source.id}/${skill.name}/${file.path}`
        );
        const fileLines = parseFrontmatter(fileRaw).body.split("\n");
        const headingLine = fileLines.find((l) => /^#{1,2} /.test(l));
        const heading = headingLine ? plainText(headingLine.replace(/^#+ /, "")) : file.path;
        const fileEntryId = `${skillId}#file:${file.path}`;
        const fileKeywords = emitSectionKeywords
          ? guardedExtractKeywords(fileLines.join("\n"), {
              exclude: [fileEntryId, heading, "skills", "skill-section"]
            })
          : [];
        entries.push({
          ...skillEntryBase(source, syncedAt),
          id: fileEntryId,
          kind: "skill-section",
          description: heading,
          ...(fileKeywords.length > 0 ? { keywords: fileKeywords } : {}),
          // Same search exclusion as ## sections (2026-07-13 A/B; see above).
          searchable: false,
          transport: transportFor(file)
        });
      }
    }
  }
  return entries;
}

// ADR-0005 experiment arms: B (default, whole skills searchable), A (sections searchable), C (no skills searchable).

const SKILLS_FORM_ARMS = ["A", "B", "C"];

function applySkillsFormArm(entries, arm) {
  if (arm === "B") return entries;
  if (arm === "A") {
    return entries.map((e) => {
      if (e.service !== "skills" || e.kind !== "skill-section") return e;
      const { searchable, ...rest } = e;
      return rest;
    });
  }
  return entries.map((e) => (e.service === "skills" ? { ...e, searchable: false } : e));
}

/** SHA-256 hex of a stable JSON projection (audit output for arm runs). */
function sha256Json(value) {
  return createHash("sha256").update(JSON.stringify(value), "utf8").digest("hex");
}

/** Attach and fail-loud validate query-independent recovery edges. */
export function attachRetrievalProfiles(entries, profiles = RETRIEVAL_PROFILES) {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const profiled = new Set();
  const out = entries.map((entry) => {
    const profile = profiles[entry.id];
    if (profile === undefined) return entry;
    if (entry.kind !== "operation") {
      throw new Error(`retrieval profile key "${entry.id}" is not an operation`);
    }
    profiled.add(entry.id);
    const targets = new Set();
    for (const edge of profile.recoverWith ?? []) {
      const target = byId.get(edge.id);
      if (!target || target.kind !== "operation") {
        throw new Error(`retrieval profile "${entry.id}" references non-exposed operation "${edge.id}"`);
      }
      if (edge.id === entry.id) throw new Error(`retrieval profile "${entry.id}" contains a self-edge`);
      if (targets.has(edge.id)) throw new Error(`retrieval profile "${entry.id}" repeats target "${edge.id}"`);
      targets.add(edge.id);
      if (!Array.isArray(edge.on) || edge.on.length === 0) {
        throw new Error(`retrieval profile "${entry.id}" target "${edge.id}" has no trigger reasons`);
      }
      if (edge.relation === "detail" && detailJoinKeys(entry, { ...target, retrievalProfile: profiles[edge.id] }) === null) {
        throw new Error(
          `retrieval profile "${entry.id}" detail edge to "${edge.id}" needs a detail-lane target whose required inputs the source's rows carry`
        );
      }
    }
    return { ...entry, retrievalProfile: profile };
  });
  for (const id of Object.keys(profiles)) {
    if (!profiled.has(id)) throw new Error(`retrieval profile key "${id}" matched no exposed operation`);
  }
  return out;
}

/** Attach the one-line caveat a compact search card must keep. Fails on drift. */
export function attachCardCaveats(entries, caveats = CARD_CAVEATS) {
  const attached = new Set();
  const out = entries.map((entry) => {
    const caveat = caveats[entry.id];
    if (caveat === undefined) return entry;
    if (entry.kind !== "operation") throw new Error(`card caveat key "${entry.id}" is not an operation`);
    if (
      typeof caveat !== "string" ||
      !/^\S[^\r\n\u2028\u2029]*\.$/u.test(caveat) ||
      caveat.length > CARD_CAVEAT_MAX_CHARS
    ) {
      throw new Error(
        `card caveat "${entry.id}" must be one line of at most ${CARD_CAVEAT_MAX_CHARS} characters that ends with a period`
      );
    }
    attached.add(entry.id);
    return { ...entry, cardCaveat: caveat };
  });
  for (const id of Object.keys(caveats)) {
    if (!attached.has(id)) throw new Error(`card caveat key "${id}" matched no exposed operation`);
  }
  return out;
}

// ADR-0003 backstop over the assembled manifest: rejects non-exposed `service.op` tokens
// (needs full `opIds` allowlist) and delegates raw-path/retired-skill checks to
// scripts/emitted-text-guard.mjs. Guards operation schemas too.
export function assertNoNonExposedRefs(entries) {
  const opIds = new Set(entries.filter((e) => e.kind === "operation").map((e) => e.id));
  // Service-callable tokens ("scout.getPartners"); the lookbehind skips
  // dotted prefixes so skill ids like "skills.stellar-dev.<name>" never match,
  // and TLD-shaped tokens ("lumenloop.com" in prose URLs) are ignored.
  const callableRe = /(?<![.\w])(?:lumenloop|scout|stellarDocs|stellarOrg)\.[A-Za-z_]\w*/g;
  const TLDS = new Set(["com", "org", "net", "io", "xyz", "dev", "app", "buzz"]);
  for (const entry of entries) {
    const text = [
      entry.description ?? "",
      entry.fullDescription ?? "",
      entry.cardCaveat ?? "",
      ...(entry.keywords ?? []),
      ...(entry.routingKeywords ?? []),
      ...(entry.routingPhrases ?? []).flatMap((phrase) => phrase.tokens),
      ...(entry.routingExclusions ?? []).flatMap((exclusion) => exclusion.tokens),
      ...(entry.knownAliases ?? []),
      ...(entry.knownAliasTriggers ?? []),
      // Operation schemas ship to the model through signatures and
      // describe/catalog views. Guard their whole JSON.
      ...(entry.kind === "operation"
        ? [JSON.stringify(entry.inputSchema), JSON.stringify(entry.outputSchema)]
        : [])
    ].join("\n");
    for (const token of text.match(callableRe) ?? []) {
      if (TLDS.has(token.split(".")[1])) continue;
      if (!opIds.has(token)) {
        throw new Error(
          `ADR-0003 leak: entry "${entry.id}" emits a reference to non-exposed operation ` +
            `"${token}" — scrub or rewrite the source text (scripts/description-notes.mjs / ` +
            `scripts/exposure.mjs).`
        );
      }
    }
    assertNoNonExposedRefsInText(text, `entry "${entry.id}"`);
  }
}

async function main() {
  const lumenloop = readJson("inventory/lumenloop.json");
  const stellarLight = readJson("inventory/stellar-light.json");
  const stellarDocsSpec = readJson("specs/stellar-docs.json");
  const stellarDocsTitles = readJson("inventory/stellar-docs-titles.json");
  const stellarOrgSpec = readJson("specs/stellar-org.json");
  const skillsManifest = readJson("ecosystem-skills/MANIFEST.json");
  assertLumenloopExposureResolves(lumenloop);
  assertScoutExclusionsResolve(stellarLight.openapi);
  assertSideEffectingOpsExcluded(stellarLight.openapi);

  // Experiment-arm selection. Arm B is the shipped default. Any non-B arm
  // requires --out so a variant can
  // never overwrite the shipped manifest).
  const armIdx = process.argv.indexOf("--skills-form");
  const arm = armIdx >= 0 ? process.argv[armIdx + 1] : "B";
  if (!SKILLS_FORM_ARMS.includes(arm)) {
    throw new Error(`--skills-form must be one of ${SKILLS_FORM_ARMS.join("|")}, got "${arm}"`);
  }
  const outIdx = process.argv.indexOf("--out");
  const outPath = outIdx >= 0 ? resolve(process.argv[outIdx + 1]) : OUT_PATH;
  if (arm !== "B" && outIdx < 0) {
    throw new Error(`--skills-form ${arm} requires --out <path>: variant manifests never overwrite ${OUT_PATH}`);
  }

  // Skill bodies are not vendored here: loadSkillTexts fetches each pinned
  // file (or reads the gitignored working cache) and verifies it against the
  // git blob hash in MANIFEST.json — the same bytes, checked the same way, the
  // Worker verifies at read time.
  const skillTexts = await loadSkillTexts(skillsManifest);

  const stellarDocsEntries = buildStellarDocs(stellarDocsSpec);
  const stellarOrgEntries = attachOperationKeywords(buildStellarOrg(stellarOrgSpec));
  const scout = buildScout(stellarLight);
  const lumenloopEntries = attachOperationKeywords(buildLumenloop(lumenloop));
  // Curated routing vocabulary precedes schema keywords, which exclude it.
  const scoutEntries = attachOperationKeywords(attachRoutingPhrases(
    attachRoutingKeywords(scout.entries, scout.routingExtras), scout.routingPhraseExtras
  ));
  const skillEntries = buildSkills(skillsManifest, skillTexts, arm);
  const titleExtras = stellarDocsTitleExtras(stellarDocsEntries, stellarDocsTitles, [
    ...lumenloopEntries, ...scoutEntries, ...stellarDocsEntries, ...skillEntries
  ]);
  const entries = applySkillsFormArm(
    attachCardCaveats(attachKnownAliases(attachRetrievalProfiles(
      [
        ...lumenloopEntries,
        ...scoutEntries,
        // Docs ops carry page-title vocabulary (hundreds of distinct frequency-1
        // tokens post-DF) — the default 64 cap truncates the alphabetical tail,
        // so they get a roomier cap. Still bounded: 12 ops × ≤256 short tokens.
        ...attachOperationKeywords(
          stellarDocsEntries,
          titleExtras,
          { cap: 256 }
        ),
        ...stellarOrgEntries,
        ...skillEntries
      ].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    ))),
    arm
  );

  const ids = new Set();
  for (const entry of entries) {
    if (ids.has(entry.id)) throw new Error(`duplicate catalog id: ${entry.id}`);
    ids.add(entry.id);
  }

  assertBuildAuthorityIdsResolve(entries);
  assertSkillDescriptionOverrideIdsResolve(
    entries.filter((entry) => entry.kind === "skill").map((entry) => entry.id),
    "build-catalog"
  );

  assertNoNonExposedRefs(entries);

  // generatedAt = newest input snapshot (deterministic; never wall clock).
  // Includes stellar-docs-titles.json's fetchedAt: its page-title vocabulary
  // feeds the manifest `keywords`, so a titles-only refresh must move the stamp.
  const generatedAt = [
    lumenloop.fetchedAt,
    stellarLight.fetchedAt,
    stellarDocsSpec.authoredAt,
    stellarDocsTitles.fetchedAt,
    stellarOrgSpec.authoredAt,
    skillsManifest.synced_at
  ].reduce((max, ts) => (Date.parse(ts) > Date.parse(max) ? ts : max));

  // The stellarDocs corpus taxonomy stays in specs/stellar-docs.json. It
  // reaches the model through the super spec. The scorer, adapters, and
  // codemode.catalog() do not need a manifest copy.
  const catalog = sortKeysDeep({ version: 1, generatedAt, entries });
  mkdirSync(dirname(outPath), { recursive: true });
  const manifestBytes = `${JSON.stringify(catalog, null, 2)}\n`;
  writeFileAtomic(outPath, manifestBytes);

  // Treatment audit (experiment validity record): identical inputs must be
  // provable across arms — ops byte-identical, skill pins fixed, only the
  // skills search representation moving. Printed for every build; the arm
  // harness records these lines with each result.
  const searchableEntries = entries.filter((e) => e.searchable !== false);
  const searchableCounts = { skill: 0, "skill-section": 0 };
  const exposedCounts = { skill: 0, "skill-section": 0 };
  for (const e of entries) {
    if (e.service === "skills") exposedCounts[e.kind] += 1;
  }
  for (const e of searchableEntries) {
    if (e.service === "skills") searchableCounts[e.kind] += 1;
  }
  console.log(
    `skills-form arm ${arm} -> ${outPath}\n` +
      `  manifest sha256 ${sha256Json(catalog)}\n` +
      `  searchable-projection sha256 ${sha256Json(searchableEntries.map((e) => e.id).sort())}\n` +
      `  operation-records sha256 ${sha256Json(entries.filter((e) => e.kind === "operation"))}\n` +
      `  searchable skills ${searchableCounts.skill} whole + ${searchableCounts["skill-section"]} sections ` +
      `(exposed in every arm: ${exposedCounts.skill} whole + ${exposedCounts["skill-section"]} sections)`
  );

  const counts = {};
  for (const entry of entries) {
    counts[`${entry.service}/${entry.kind}`] = (counts[`${entry.service}/${entry.kind}`] ?? 0) + 1;
  }
  // Transparency: name what the build filtered out (no silent surface changes).
  const excludedLumenloop = lumenloop.tools.filter(lumenloopOpExcluded).map((t) => t.name);
  console.log(`catalog/manifest.json — ${entries.length} entries`);
  for (const [key, count] of Object.entries(counts).sort()) console.log(`  ${key}: ${count}`);
  console.log(
    `  excluded at build: lumenloop ops [${excludedLumenloop.join(", ")}], ` +
      `scout ops [${[...EXCLUDED_SCOUT_OPS].join(", ")}], ` +
      `lumenloop-served skill metadata (${lumenloop.skills.length}: ` +
      `${lumenloop.skills.filter((s) => s.set !== "partner").length} public, ` +
      `${lumenloop.skills.filter((s) => s.set === "partner").length} partner name-only stubs)`
  );
}

// Gated so the guard tests (test/catalog.test.ts) can import the exported
// functions above without triggering a build; `node scripts/build-catalog.mjs`
// still builds exactly as before.
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main();
