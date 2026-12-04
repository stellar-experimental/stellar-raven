/** Model-facing text budgets and contract checks; client limits live in test/helpers/mcp-tool-metadata.ts. */
import { describe, expect, it } from "vitest";
import { assertGeneratedTextNoNonExposedRefs } from "../scripts/build-family-text.mjs";
import { getCatalog } from "../src/catalog/load";
import {
  CLAUDE_CODE_INSTRUCTIONS_CAP_CHARS,
  CLAUDE_CODE_TOOL_DESCRIPTION_CAP_CHARS,
  CODEX_CATALOGUE_LINE_CHARS,
  GROK_CUT_CHARS,
  OPENCODE_LISTING_CHARS
} from "./helpers/mcp-tool-metadata";
import { SEARCH_OPENING } from "../src/mcp/family-text";
import {
  BASE_SERVER_INSTRUCTIONS,
  EXECUTE_DESCRIPTION,
  SEARCH_KINDS,
  SEARCH_DESCRIPTION,
  SERVER_INSTRUCTIONS,
  UPSTREAM_DOC_LINKS,
  rankedSearchInputSchema,
  searchNextSteps
} from "../src/mcp/tools";

describe("server instructions — Claude Code character budget", () => {
  it(`keeps the whole instructions string within ${CLAUDE_CODE_INSTRUCTIONS_CAP_CHARS} chars, so no client on the current limit cuts the contract`, () => {
    expect(SERVER_INSTRUCTIONS.length).toBeLessThanOrEqual(CLAUDE_CODE_INSTRUCTIONS_CAP_CHARS);
  });

  it(`keeps BASE within ${GROK_CUT_CHARS} chars, the smallest measured cut (Grok CLI), so it arrives whole`, () => {
    expect(BASE_SERVER_INSTRUCTIONS.length).toBeLessThanOrEqual(GROK_CUT_CHARS);
    expect(SERVER_INSTRUCTIONS.length).toBeLessThanOrEqual(GROK_CUT_CHARS);
  });

  it("what survives truncation IS the whole contract — BASE ends on a sentence boundary", () => {
    expect(BASE_SERVER_INSTRUCTIONS.endsWith(".")).toBe(true);
  });

  it(`opens with one line of at most ${CODEX_CATALOGUE_LINE_CHARS} chars that ends in a full stop and stands alone`, () => {
    const firstLine = SERVER_INSTRUCTIONS.split("\n")[0]!;
    expect(firstLine.length).toBeLessThanOrEqual(CODEX_CATALOGUE_LINE_CHARS);
    expect(firstLine.endsWith(".")).toBe(true);
    expect(firstLine).toContain("`search`");
    expect(firstLine).toContain("`execute`");
  });

  it("carries the runtime contract identifiers", () => {
    for (const token of [
      "ok: true, data, asOf, asOfBasis, caveat?",
      "soft-empty",
      "no-rows",
      "unverified-match",
      "codemode.describe(",
      "codemode.skill.read(",
      "codemode.artifact.info(",
      "codemode.artifact.read("
    ]) {
      expect(SERVER_INSTRUCTIONS, token).toContain(token);
    }
  });

  it("binds the surface to one official upstream doc URL per service, on `search`", () => {
    const urls = [
      "https://api.lumenloop.com/v1/docs",
      "https://stellarlight.xyz/api/openapi.json",
      "https://developers.stellar.org/docs"
    ];
    for (const url of urls) expect(UPSTREAM_DOC_LINKS).toContain(url);
    // Reference metadata rides last, behind the contract the model acts on.
    expect(SEARCH_DESCRIPTION.endsWith(UPSTREAM_DOC_LINKS)).toBe(true);
    // The execute description spends that room on scripting rules instead.
    expect(EXECUTE_DESCRIPTION).not.toContain("Upstream docs");
  });

  it("advertises only searchable kinds while preserving exact section reads", () => {
    expect(SEARCH_KINDS).toEqual(["operation", "skill"]);
    expect(rankedSearchInputSchema.kind.description).toContain("not independent search hits");
    expect(SEARCH_DESCRIPTION).toContain("availableSections");
    expect(SEARCH_DESCRIPTION).not.toMatch(/kind.*skill sections/i);
  });

  it("labels recovery as caller-reported rather than host-verified execution", () => {
    const reason = rankedSearchInputSchema.reason.description ?? "";
    const recoverFrom = rankedSearchInputSchema.recoverFrom.description ?? "";
    for (const contract of [reason, recoverFrom]) {
      expect(contract).toMatch(/caller(?:-reported| reports)/i);
      expect(contract).not.toMatch(/evidence of a prior|verified attempt/i);
    }
    expect(recoverFrom).toContain("not an execution ledger");
  });
});

describe("tool descriptions — one contract inside the character cap", () => {
  it(`fits each whole description inside ${CLAUDE_CODE_TOOL_DESCRIPTION_CAP_CHARS} chars, so nothing is clipped`, () => {
    expect(SEARCH_DESCRIPTION.length).toBeLessThanOrEqual(CLAUDE_CODE_TOOL_DESCRIPTION_CAP_CHARS);
    expect(EXECUTE_DESCRIPTION.length).toBeLessThanOrEqual(CLAUDE_CODE_TOOL_DESCRIPTION_CAP_CHARS);
  });

  it(`keeps each description within ${GROK_CUT_CHARS} chars, the smallest measured cut; growth past it needs a measured reason`, () => {
    expect(SEARCH_DESCRIPTION.length).toBeLessThanOrEqual(GROK_CUT_CHARS);
    expect(EXECUTE_DESCRIPTION.length).toBeLessThanOrEqual(GROK_CUT_CHARS);
  });

  it(`opens each description with a first line of whole sentences that ends inside ${OPENCODE_LISTING_CHARS} chars, where OpenCode lists them`, () => {
    for (const [name, text] of Object.entries({ search: SEARCH_DESCRIPTION, execute: EXECUTE_DESCRIPTION })) {
      const firstLine = text.split("\n")[0]!;
      expect(firstLine.length, name).toBeLessThanOrEqual(OPENCODE_LISTING_CHARS);
      expect(firstLine.endsWith("."), name).toBe(true);
      // The line break follows at once, so the cut falls after the sentence, not inside the next one.
      expect(text[firstLine.length + 1], name).toBe("\n");
    }
  });

  it("the search opening names every operation family of the catalog and says hits are not evidence", () => {
    const families = new Set(
      getCatalog().entries.filter((entry) => entry.kind === "operation").map((entry) => entry.service)
    );
    const firstLine = SEARCH_DESCRIPTION.split("\n")[0]!;
    for (const family of families) expect(firstLine, family).toContain(family);
    expect(firstLine).toContain("not evidence");
    expect(SEARCH_DESCRIPTION.startsWith(SEARCH_OPENING)).toBe(true);
  });

  it("search carries the card and discovery contract tokens", () => {
    for (const token of [
      "`signature`",
      "`outputKeys`",
      "`outputItemKeys`",
      "`availableSections`",
      "codemode.describe(",
      "widerCandidates"
    ]) {
      expect(SEARCH_DESCRIPTION, token).toContain(token);
    }
  });

  it("execute carries the sandbox globals, envelope signals, and helpers", () => {
    for (const token of [
      "lumenloop",
      "scout",
      "stellarDocs",
      "stellarOrg",
      "codemode",
      "{ ok: true, data, asOf, asOfBasis, caveat? }",
      ".data",
      "soft-empty",
      "no-rows",
      "unverified-match",
      "codemode.describe(",
      "codemode.search(",
      "codemode.skill.read(",
      "r.data.sections"
    ]) {
      expect(EXECUTE_DESCRIPTION, token).toContain(token);
    }
  });

  it("names only exposed operations, and its worked example matches their schemas", () => {
    const catalog = getCatalog();
    const operations = new Map(
      catalog.entries.filter((entry) => entry.kind === "operation").map((entry) => [entry.id, entry])
    );
    // The guard checks every `service.name` token, in prose or in a call, against the manifest.
    const buildPageHint = searchNextSteps(
      { hits: [{}], truncated: true, widerCandidates: [] } as unknown as Parameters<typeof searchNextSteps>[0],
      { buildPlaybookHit: true }
    );
    expect(buildPageHint).toContain("scout.searchRepos");
    for (const [label, text] of Object.entries({
      SEARCH_DESCRIPTION,
      EXECUTE_DESCRIPTION,
      SERVER_INSTRUCTIONS,
      buildPageHint
    })) {
      expect(() => assertGeneratedTextNoNonExposedRefs(text, catalog.entries, label)).not.toThrow();
    }
    // It rejects an id that exists nowhere, written as prose and written as a call.
    for (const typo of ["Use `scout.searchReserch` for history.", "await scout.searchReserch({ query })"]) {
      expect(() => assertGeneratedTextNoNonExposedRefs(typo, catalog.entries, "fixture")).toThrow(/scout\.searchReserch/);
    }
    // Each call in the example passes only declared input fields.
    for (const [, id, args] of EXECUTE_DESCRIPTION.matchAll(/\b((?:lumenloop|stellarDocs)\.\w+)\(\{([^}]*)\}\)/g)) {
      const declared = Object.keys((operations.get(id!)!.inputSchema as { properties: object }).properties);
      for (const [, field] of args!.matchAll(/(\w+):/g)) expect(declared, `${id} ${field}`).toContain(field);
    }
  });
});
