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

import { rwaEntry } from "./fixtures/rwa-routing.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const catalog: Catalog = loadManifest(JSON.parse(readFileSync(join(ROOT, "catalog", "manifest.json"), "utf8")));
// The fixture adds one inventory operation only for admission tests. Production exposure stays closed.
const rwaCatalog = loadManifest({ ...catalog, entries: [...catalog.entries, rwaEntry] });

function ids(query: string, source = catalog): string[] {
  return searchCatalog(source, { query, limit: 5 }).map((hit) => hit.id);
}

describe("issue #141 routing acceptance", () => {
  it("keeps the eight attributed rows clean", () => {
    const rows = [
      [
        "What happened in the YieldBlox/Reflector oracle-manipulation incident, roughly how much was lost/recovered, and what are the design lessons?",
        ["scout.searchResearch"]
      ],
      [
        "Has anything like tokenized real-world assets or on-chain funds been funded through the SCF?",
        ["scout.getRwaAssets", "lumenloop.funding_search"]
      ],
      [
        "List the Stellar network passphrases for the public network, testnet, and futurenet — what is the exact passphrase string for each?",
        ["stellarDocs.search_protocol_concepts_docs"]
      ],
      ["How do I create my first Soroban smart contract?", ["skills.stellar-dev.smart-contracts"]],
      [
        "Does Stellar execute smart-contract transactions in parallel, and when did that capability ship?",
        ["stellarDocs.search_docs"]
      ],
      [
        "Is reentrancy a concern in Soroban smart contracts the way it is on Ethereum?",
        ["stellarDocs.search_soroban_contract_docs"]
      ],
      [
        "How does account merge work, what must I clear first, and can I use it to reclaim locked base-reserve XLM?",
        ["stellarDocs.search_docs_in_category"]
      ],
      [
        "Since XLM has no native protocol staking, how can I build a staking or yield feature for my own Soroban token?",
        ["stellarDocs.search_asset_token_docs"]
      ]
    ] as const;

    for (const [query, alternatives] of rows) {
      const ranked = ids(query);
      expect(alternatives.some((expected) => ranked.includes(expected)), query).toBe(true);
    }
  });

  it.each(["through", "network", "each", "walk through"])(
    "does not route searchResearch from generic wording: %s",
    (query) => expect(ids(query)).not.toContain("scout.searchResearch")
  );

  it("requires repository intent for explainRepo", () => {
    expect(ids("contract")).not.toContain("scout.explainRepo");
    expect(ids("explain the contract repository code")).toContain("scout.explainRepo");
  });

  it("keeps account-merge documentation above hackathonBrief", () => {
    const ranked = ids(
      "How does account merge work, what must I clear first, and can I use it to reclaim locked base-reserve XLM?"
    );
    expect(ranked.indexOf("stellarDocs.search_docs_in_category")).toBeGreaterThanOrEqual(0);
    expect(ranked.indexOf("scout.hackathonBrief")).toBe(-1);
  });

  it("keeps the RFP improvement", () => {
    expect(ids(
      "Is there an open SCF RFP for developer tooling or indexing infrastructure I could build against?"
    )).toContain("scout.getRfps");
  });

  it.each([
    "How does SCF community voting work — what is Neural Quorum Governance and who can vote?",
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
    "What project categories does the Stellar ecosystem directory actually track — give me the controlled list of category values it uses.",
    "ecosystem project category filter",
    "directory project categories list"
  ])("keeps the filtered directory search visible for vocabulary intent: %s", (query) => {
    // terms_list is searchable:false (ADR-0013); the filter vocabulary is reached from projects_search.
    const ranked = ids(query);
    expect(ranked).toContain("lumenloop.projects_search");
    expect(ranked).not.toContain("lumenloop.terms_list");
  });

  it("applies the vocabulary rule to another directory field", () => {
    const ranked = ids("List the exact region values allowed by the project directory.");
    expect(ranked).toContain("lumenloop.projects_search");
    expect(ranked).not.toContain("lumenloop.terms_list");
  });

  // A searchable:false operation never ranks, so the card of the search that leads to it is the
  // one place a public search page can name it. The card states each follow-up call with its
  // argument, which is not the row field's name.
  it.each([
    ["lumenloop.projects_search", ["terms_list({vocabulary})", "projects_get({project: row.slug})"], ["terms_list"]],
    ["lumenloop.documents_search", ["terms_list({vocabulary})", "documents_get({document: row.id})"], ["terms_list", "documents_get"]],
    ["lumenloop.knowledge_search", ["knowledge_get({note: row.id})"], ["knowledge_get"]]
  ])("names the follow-up calls on the %s card", (id, calls, unranked) => {
    const hit = searchCatalog(catalog, { query: id, limit: 5 }).find((candidate) => candidate.id === id);
    expect(hit).toBeDefined();
    const card = compactCard(catalog, { id, description: hit!.description });
    expect(card.description.length).toBeLessThanOrEqual(SEARCH_CARD_DESCRIPTION_CHARS);
    for (const call of calls) {
      expect(card.description).toContain(call);
      // The card never names an operation the catalog does not expose.
      const target = `lumenloop.${call.slice(0, call.indexOf("("))}`;
      expect(catalog.entries.some((entry) => entry.id === target)).toBe(true);
    }
    for (const name of unranked) {
      expect(catalog.entries.find((entry) => entry.id === `lumenloop.${name}`)?.searchable).toBe(false);
      expect(ids(`lumenloop.${name}`)).not.toContain(`lumenloop.${name}`);
    }
  });

  it("keeps RWA excluded from the accepted-policy manifest", () => {
    expect(catalog.entries.some((entry) => entry.id === "scout.getRwaAssets")).toBe(false);
  });

  it("separates RWA discovery from implementation", () => {
    for (const query of [
      "Which tokenized real-world assets are live on Stellar?",
      "Show verified tokenized treasury funds and their issuers on Stellar.",
      "Are tokenized bonds and real estate assets live on Stellar?",
      "Is Franklin Templeton BENJI actually issued on Stellar?"
    ]) {
      expect(ids(query, rwaCatalog), query).toContain("scout.getRwaAssets");
    }
    for (const query of [
      "How do I get test XLM from Friendbot?",
      "What is Stellar RPC?",
      "How can I reduce a Soroban WASM binary size?",
      "How do I simulate a transaction?",
      "How do I fetch account balances?",
      "How do I create and issue a custom Stellar asset?",
      "How do I build a tokenization contract on Stellar?",
      "Walk me through issuing a new custom token on Stellar from scratch."
    ]) {
      expect(ids(query, rwaCatalog), query).not.toContain("scout.getRwaAssets");
    }
  });

  // These three documented admission defects keep RWA outside the production surface.
  // Execute each desired assertion. An unexpected pass requires review and removal of .fails.
  // See src/policy/scout-exposure.ts and .agents/TODO.md.
  it.fails.each([
    "Simulate a transfer of a tokenized bond through Stellar RPC.",
    "How do I read a wallet balance for tokenized treasury assets?",
    "As a Stellar asset issuer, can I charge transfer fees, cap supply, or freeze a holder, and what is actually possible at the protocol level?"
  ])("keeps mixed implementation intent out of RWA discovery: %s", (query) => {
    expect(ids(query, rwaCatalog)).not.toContain("scout.getRwaAssets");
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
    "What is Soroswap and what makes it different from other Stellar DEXes?",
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

  // This wording ranks scout.analyzeEcosystem first and the dated semantic lane second, so the
  // assertion allows either of the top two places. analyzeEcosystem's upstream routing text
  // carries "current", "tvl" and "trend" (its tvl and developers dimensions); the documents
  // search text carries only "current". Drop "current" from the query and analyzeEcosystem
  // leaves the page. An ecosystem TVL rollup is a fair answer here, so neither order is forced.
  it("keeps dated semantic lane ahead of exact title-only search on quantitative TVL trend freshness", () => {
    const ranked = ids("Show Blend current TVL trend for this quarter.");
    const semanticIdx = ranked.indexOf("lumenloop.documents_search");
    expect(semanticIdx).toBeGreaterThanOrEqual(0);
    expect(semanticIdx).toBeLessThanOrEqual(1);
    const titleIdx = ranked.indexOf("stellarDocs.search_doc_titles");
    if (titleIdx !== -1) expect(semanticIdx).toBeLessThan(titleIdx);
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
