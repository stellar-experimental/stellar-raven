import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadManifest,
  searchCatalog,
  type Catalog
} from "../src/catalog/search.ts";
import { SEARCH_CARD_DESCRIPTION_CHARS, compactCard } from "../src/mcp/tools.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const catalog: Catalog = loadManifest(JSON.parse(readFileSync(join(ROOT, "catalog", "manifest.json"), "utf8")));

function ids(query: string): string[] {
  return searchCatalog(catalog, { query, limit: 5 }).map((hit) => hit.id);
}

describe("issue #141 routing acceptance", () => {
  it.each(["through", "network", "each", "walk through"])(
    "does not route searchResearch from generic wording: %s",
    (query) => expect(ids(query)).not.toContain("scout.searchResearch")
  );

  it("requires repository intent for explainRepo", () => {
    expect(ids("contract")).not.toContain("scout.explainRepo");
    expect(ids("explain the contract repository code")).toContain("scout.explainRepo");
  });

  it.each([
    "Research SCF neural quorum governance and community vote mechanics.",
    "Find cited SCF research about neural quorum governance.",
    "What does the SCF handbook say about neural quorum governance?"
  ])("admits dense exact routing vocabulary: %s", (query) => {
    expect(ids(query)).toContain("scout.searchResearch");
  });

  // "SCF community funding" left this list in Scout 1.9.157: expanding the sdf-org
  // useWhen entry (33 -> 41 tokens) evicted it from the 256-token phrase budget and
  // admitted the "funding & governance / SCF program mechanics" useWhen phrase, where
  // all three tokens match one coherent searchResearch phrase. "SCF handbook funding
  // for existing products" exercises the product/funding notFor exclusion instead
  // (removing notFor[0] admits scout.searchResearch at rank 2).
  it.each([
    "SCF handbook funding for existing products",
    "How do I deploy a Soroban contract?",
    "Rank GitHub source code projects by quality."
  ])("does not admit broad research from weak or excluded evidence: %s", (query) => {
    expect(ids(query)).not.toContain("scout.searchResearch");
  });

  it("does not admit an excluded operation with zero enum-property witnesses", () => {
    expect(ids("regional services directory")).not.toContain("scout.getPartners");
  });

  it("does not admit an excluded operation with one enum-property witness", () => {
    expect(ids("LatAm services")).not.toContain("scout.getPartners");
  });

  it("admits complete enum values from two distinct input properties", () => {
    expect(ids("LatAm asset issuers services")).toContain("scout.getPartners");
  });

  it("matches a multi-token enum value and a compact enum alias", () => {
    expect(ids("LatAm asset issuer services")).toContain("scout.getPartners");
  });

  it("lets a two-token notFor match reject before enum admission", () => {
    expect(ids("projects built by LatAm asset issuers"))
      .not.toContain("scout.getPartners");
  });

  it("does not count repeated enum evidence from one property twice", () => {
    expect(ids("LatAm and Europe services")).not.toContain("scout.getPartners");
  });

  it("does not count an incomplete multi-token enum value", () => {
    expect(ids("LatAm asset services")).not.toContain("scout.getPartners");
  });

  it.each([
    "ecosystem project category filter",
    "directory project categories list"
  ])("keeps the filtered directory search visible for vocabulary intent: %s", (query) => {
    expect(ids(query)).toContain("lumenloop.projects_search");
  });

  it("applies the vocabulary rule to another directory field", () => {
    expect(ids("List the exact region values allowed by the project directory."))
      .toContain("lumenloop.projects_search");
  });

  // A searchable:false operation never ranks, so a bounded searchable card must name it
  // with a valid input argument from its schema (ADR-0013).
  it("names every searchable:false operation with a valid argument on a bounded searchable card", () => {
    const searchableCards = catalog.entries
      .filter((entry) => entry.kind === "operation" && entry.searchable !== false)
      .map((entry) => compactCard(catalog, { id: entry.id, description: entry.description }));
    const hiddenOps = catalog.entries.filter(
      (entry) => entry.kind === "operation" && entry.searchable === false
    );
    expect(hiddenOps.length).toBeGreaterThan(0);
    for (const hidden of hiddenOps) {
      const shortName = hidden.id.slice(hidden.id.indexOf(".") + 1);
      const pattern = new RegExp(`\\b${shortName}\\(\\{\\s*([a-zA-Z_]\\w*)`);
      const props = (hidden.inputSchema as { properties?: Record<string, unknown> } | null)?.properties ?? {};
      const matchingCard = searchableCards.find((card) => pattern.test(card.description));
      expect(matchingCard, hidden.id).toBeDefined();
      expect(matchingCard!.description.length, hidden.id).toBeLessThanOrEqual(SEARCH_CARD_DESCRIPTION_CHARS);
      const param = matchingCard!.description.match(pattern)![1]!;
      expect(Object.hasOwn(props, param), `${hidden.id} param ${param}`).toBe(true);
    }
  });

  it("keeps RWA excluded from the accepted-policy manifest", () => {
    expect(catalog.entries.some((entry) => entry.id === "scout.getRwaAssets")).toBe(false);
  });

  it("keeps fresh intent controls separate", () => {
    expect(ids("Which verified treasury tokens exist on Stellar today?"))
      .not.toContain("scout.explainRepo");
    expect(ids("Show the permitted region vocabulary before I filter the directory."))
      .toContain("lumenloop.projects_search");
    expect(ids("Help me develop a contract project"))
      .not.toContain("scout.explainRepo");
  });

  it("keeps a negated source modifier from rejecting stablecoin discovery", () => {
    expect(ids("Which stablecoins are issued or live on Stellar?")[0])
      .toBe("scout.getStablecoins");
    expect(ids("Which fiat-pegged stablecoins are issued on Stellar?")[0])
      .toBe("scout.getStablecoins");
    expect(ids("Which stablecoins issued assets?"))
      .toContain("scout.getStablecoins");
    expect(ids("Which stablecoins are issued as Stellar assets?"))
      .toContain("scout.getStablecoins");
    expect(ids("Which non-stablecoin issued assets exist?"))
      .not.toContain("scout.getStablecoins");
    expect(ids("Which non-stablecoin governance tokens are issued on Stellar?"))
      .not.toContain("scout.getStablecoins");
    expect(ids("List utility tokens issued on Stellar that are not stablecoins."))
      .not.toContain("scout.getStablecoins");
  });

  it.each([
    "soroswap compared with other stellar dexes",
    "SOROSWAP compared with other Stellar DEXes",
    "Soroswap: how does this Stellar DEX differ?"
  ])("uses repeated directory examples without case or word-order dependence: %s", (query) => {
    expect(ids(query)).toContain("scout.searchProjects");
  });

  it("does not turn a named implementation question into directory lookup", () => {
    expect(ids("How do I use Soroswap SDK bindings?"))
      .not.toContain("scout.searchProjects");
  });

  it.each([
    "What's Blend's TVL today and how has it trended this quarter?",
    "How has Blend TVL changed recently, and what is it today?"
  ])("places a selected dated semantic lane first for multi-token freshness: %s", (query) => {
    expect(ids(query)[0]).toBe("lumenloop.documents_search");
  });

  it.each([
    ["What is Stellar RPC?", "stellarDocs.search_rpc_horizon_data_docs"],
    ["How do I use Stellar RPC to simulate a transaction?", "stellarDocs.search_rpc_horizon_data_docs"],
    ["How do I issue USDC on Stellar?", "stellarDocs.search_asset_token_docs"],
    ["What is the current Soroban CLI version today?", "stellarDocs.search_soroban_contract_docs"],
    ["What is the latest SEP this quarter?", "stellarDocs.search_anchor_sep_docs"]
  ])("keeps technical intent ahead of unrelated directory search: %s", (query, expectedFirst) => {
    const ranked = ids(query);
    expect(ranked[0]).toBe(expectedFirst);
    expect(ranked).not.toContain("scout.searchProjects");
  });
});
