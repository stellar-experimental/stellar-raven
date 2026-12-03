/**
 * Query-independent retrieval contingencies. Keys and targets are exact
 * exposed operation IDs; no entity names, query strings, or paid operations
 * belong here. The catalog builder validates every edge and fails on drift.
 */

const BROAD_MISS = ["empty", "weak", "adjacent", "ambiguous"];
const CORROBORATE = ["weak", "adjacent", "ambiguous", "partial"];
const ANY_MISS = ["empty", "weak", "adjacent", "ambiguous", "partial"];

export const RETRIEVAL_PROFILES = {
  // One operation per corpus: the retrieval mode is an argument (`match`), and each row reports
  // how it was found (`match.via`). A lane here is the operation's default behaviour.
  "lumenloop.projects_search": { lane: "directory", emptyScope: "operation", recoverWith: [
    { id: "lumenloop.documents_search", relation: "broader-semantic", on: BROAD_MISS },
    { id: "scout.searchProjects", relation: "cross-family", on: ["empty", "ambiguous"] },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE }
  ] },
  "lumenloop.projects_get": { lane: "detail", emptyScope: "operation", recoverWith: [
    { id: "lumenloop.projects_search", relation: "structured-identity", on: BROAD_MISS },
    { id: "scout.searchProjects", relation: "cross-family", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE }
  ] },
  "lumenloop.documents_search": { lane: "semantic", emptyScope: "inconclusive", recoverWith: [
    { id: "scout.searchResearch", relation: "cited-research", on: ANY_MISS },
    { id: "stellarDocs.search_docs", relation: "cross-family", on: CORROBORATE },
    { id: "lumenloop.knowledge_search", relation: "cited-research", on: ["weak", "partial"] }
  ] },
  "lumenloop.funding_search": { lane: "directory", emptyScope: "operation", recoverWith: [
    { id: "scout.searchProjects", relation: "structured-identity", on: BROAD_MISS },
    { id: "lumenloop.documents_search", relation: "broader-semantic", on: CORROBORATE },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE }
  ] },
  "lumenloop.knowledge_search": { lane: "research", emptyScope: "inconclusive", recoverWith: [
    { id: "lumenloop.documents_search", relation: "broader-semantic", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE },
    { id: "stellarDocs.search_docs", relation: "cross-family", on: CORROBORATE }
  ] },

  "scout.getBuilders": { lane: "directory", emptyScope: "operation", recoverWith: [
    { id: "lumenloop.documents_search", relation: "broader-semantic", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: BROAD_MISS }
  ] },
  "scout.getPeople": { lane: "directory", emptyScope: "operation", recoverWith: [
    { id: "scout.getBuilders", relation: "structured-identity", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: BROAD_MISS },
    { id: "lumenloop.documents_search", relation: "broader-semantic", on: CORROBORATE }
  ] },
  "scout.listAudits": { lane: "directory", emptyScope: "operation", recoverWith: [
    { id: "scout.searchResearch", relation: "cited-research", on: BROAD_MISS },
    { id: "lumenloop.documents_search", relation: "broader-semantic", on: CORROBORATE },
    { id: "stellarDocs.search_docs", relation: "cross-family", on: CORROBORATE }
  ] },
  "scout.getStablecoins": { lane: "directory", emptyScope: "operation", recoverWith: [
    { id: "scout.searchProjects", relation: "structured-identity", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE },
    { id: "lumenloop.documents_search", relation: "broader-semantic", on: CORROBORATE }
  ] },
  "scout.listContracts": { lane: "directory", emptyScope: "operation", recoverWith: [
    { id: "scout.searchRepos", relation: "source-code", on: ["empty", "partial"] },
    { id: "lumenloop.documents_search", relation: "broader-semantic", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE }
  ] },
  "scout.getRepoTrust": { lane: "detail", emptyScope: "operation", recoverWith: [
    { id: "scout.searchRepos", relation: "source-code", on: ["empty", "partial"] },
    { id: "lumenloop.documents_search", relation: "broader-semantic", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE }
  ] },
  "scout.searchProjects": { lane: "directory", emptyScope: "operation", recoverWith: [
    { id: "lumenloop.documents_search", relation: "broader-semantic", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE },
    { id: "scout.searchRepos", relation: "source-code", on: ["empty", "partial"] }
  ] },
  "scout.searchRepos": { lane: "directory", emptyScope: "operation", recoverWith: [
    { id: "scout.searchResearch", relation: "cited-research", on: BROAD_MISS },
    { id: "stellarDocs.search_docs", relation: "cross-family", on: CORROBORATE },
    { id: "lumenloop.documents_search", relation: "broader-semantic", on: CORROBORATE }
  ] },
  "scout.getHackathons": { lane: "directory", emptyScope: "operation", recoverWith: [
    { id: "lumenloop.documents_search", relation: "broader-semantic", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE }
  ] },
  "scout.searchHackathonBuilds": { lane: "directory", emptyScope: "operation", recoverWith: [
    { id: "scout.searchProjects", relation: "structured-identity", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE },
    { id: "lumenloop.documents_search", relation: "broader-semantic", on: CORROBORATE }
  ] },
  "scout.getHackathon": { lane: "detail", emptyScope: "operation", recoverWith: [
    { id: "lumenloop.documents_search", relation: "broader-semantic", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE }
  ] },
  "scout.getRfps": { lane: "directory", emptyScope: "operation", recoverWith: [
    { id: "lumenloop.documents_search", relation: "broader-semantic", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE }
  ] },
  "scout.getPartners": { lane: "directory", emptyScope: "operation", recoverWith: [
    { id: "scout.searchProjects", relation: "structured-identity", on: BROAD_MISS },
    { id: "lumenloop.documents_search", relation: "broader-semantic", on: CORROBORATE },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE }
  ] },
  "scout.searchResearch": { lane: "research", emptyScope: "corpus", recoverWith: [
    { id: "stellarDocs.search_docs", relation: "cross-family", on: CORROBORATE },
    { id: "lumenloop.documents_search", relation: "broader-semantic", on: CORROBORATE }
  ] },
  "scout.scfPitch": { lane: "research", emptyScope: "inconclusive", recoverWith: [
    { id: "lumenloop.funding_search", relation: "cross-family", on: BROAD_MISS },
    { id: "scout.searchHackathonBuilds", relation: "source-code", on: ["weak", "partial"] },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE }
  ] },
  "scout.vetIdea": { lane: "research", emptyScope: "inconclusive", recoverWith: [
    { id: "lumenloop.funding_search", relation: "cross-family", on: BROAD_MISS },
    { id: "scout.searchHackathonBuilds", relation: "source-code", on: ["weak", "partial"] },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE }
  ] },

  "stellarDocs.search_docs": { lane: "corpus", emptyScope: "corpus", recoverWith: [
    { id: "scout.searchResearch", relation: "cited-research", on: BROAD_MISS },
    { id: "lumenloop.documents_search", relation: "cross-family", on: BROAD_MISS },
    { id: "stellarDocs.search_meeting_notes", relation: "corpus-wide", on: ["empty", "partial"] },
    { id: "stellarDocs.get_doc_page", relation: "detail", on: ["partial"] }
  ] },
  "stellarDocs.search_doc_titles": { lane: "exact", emptyScope: "corpus", recoverWith: [
    { id: "stellarDocs.search_docs", relation: "corpus-wide", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE },
    { id: "stellarDocs.get_doc_page", relation: "detail", on: ["partial"] }
  ] },
  "stellarDocs.search_docs_in_category": { lane: "corpus", emptyScope: "operation", recoverWith: [
    { id: "stellarDocs.search_docs", relation: "corpus-wide", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE },
    { id: "lumenloop.documents_search", relation: "cross-family", on: CORROBORATE },
    { id: "stellarDocs.get_doc_page", relation: "detail", on: ["partial"] }
  ] },
  "stellarDocs.search_meeting_notes": { lane: "corpus", emptyScope: "corpus", recoverWith: [
    { id: "stellarDocs.search_docs", relation: "corpus-wide", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE },
    { id: "lumenloop.documents_search", relation: "cross-family", on: CORROBORATE },
    { id: "stellarDocs.get_doc_page", relation: "detail", on: ["partial"] }
  ] },
  "stellarDocs.get_doc_page": { lane: "detail", emptyScope: "operation", recoverWith: [
    { id: "stellarDocs.search_docs", relation: "corpus-wide", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE }
  ] },
  "stellarDocs.search_protocol_concepts_docs": { lane: "corpus", emptyScope: "operation", recoverWith: [
    { id: "stellarDocs.search_docs", relation: "corpus-wide", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE },
    { id: "lumenloop.documents_search", relation: "cross-family", on: CORROBORATE },
    { id: "stellarDocs.get_doc_page", relation: "detail", on: ["partial"] }
  ] },
  "stellarDocs.search_rpc_horizon_data_docs": { lane: "corpus", emptyScope: "operation", recoverWith: [
    { id: "stellarDocs.search_docs", relation: "corpus-wide", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE },
    { id: "scout.explainRepo", relation: "source-code", on: CORROBORATE },
    { id: "stellarDocs.get_doc_page", relation: "detail", on: ["partial"] }
  ] },
  "stellarDocs.search_sdk_cli_tools_docs": { lane: "corpus", emptyScope: "operation", recoverWith: [
    { id: "stellarDocs.search_docs", relation: "corpus-wide", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE },
    { id: "stellarDocs.get_doc_page", relation: "detail", on: ["partial"] }
  ] },
  "stellarDocs.search_soroban_contract_docs": { lane: "corpus", emptyScope: "operation", recoverWith: [
    { id: "stellarDocs.search_docs", relation: "corpus-wide", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE },
    { id: "stellarDocs.get_doc_page", relation: "detail", on: ["partial"] }
  ] },
  "stellarDocs.search_wallet_dapp_docs": { lane: "corpus", emptyScope: "operation", recoverWith: [
    { id: "stellarDocs.search_docs", relation: "corpus-wide", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE },
    { id: "stellarDocs.get_doc_page", relation: "detail", on: ["partial"] }
  ] },
  "stellarDocs.search_anchor_sep_docs": { lane: "corpus", emptyScope: "operation", recoverWith: [
    { id: "stellarDocs.search_docs", relation: "corpus-wide", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE },
    { id: "lumenloop.documents_search", relation: "cross-family", on: CORROBORATE },
    { id: "stellarDocs.get_doc_page", relation: "detail", on: ["partial"] }
  ] },
  "stellarDocs.search_asset_token_docs": { lane: "corpus", emptyScope: "operation", recoverWith: [
    { id: "stellarDocs.search_docs", relation: "corpus-wide", on: BROAD_MISS },
    { id: "scout.searchResearch", relation: "cited-research", on: CORROBORATE },
    { id: "lumenloop.documents_search", relation: "cross-family", on: CORROBORATE },
    { id: "stellarDocs.get_doc_page", relation: "detail", on: ["partial"] }
  ] },

  "stellarOrg.search_site": { lane: "corpus", emptyScope: "corpus", recoverWith: [
    { id: "scout.searchResearch", relation: "cited-research", on: BROAD_MISS },
    { id: "lumenloop.documents_search", relation: "cross-family", on: BROAD_MISS },
    { id: "stellarOrg.get_page", relation: "detail", on: ["partial"], part: { plural: "page rows", singular: "row" } }
  ] },
  "stellarOrg.get_page": { lane: "detail", emptyScope: "operation", recoverWith: [
    { id: "stellarOrg.search_site", relation: "corpus-wide", on: BROAD_MISS }
  ] }
};
