/**
 * Shared build-time exposure exclusions (ADR-0003).
 * Used by build-catalog.mjs, build-super-spec.mjs, description-notes.mjs, and
 * src/skills/source.ts so excluded items are never emitted on Raven surfaces. Drift guards
 * against live inventories stay in build-catalog.mjs.
 */

export const ADMITTED_LUMENLOOP_OPS = new Set([
  "projects_search",
  "projects_get",
  "documents_search",
  "documents_get",
  "funding_search",
  "knowledge_search",
  "knowledge_get",
  "terms_list"
]);

export const SEARCHABLE_FALSE_LUMENLOOP_OPS = new Set(["documents_get", "knowledge_get", "terms_list"]);

export const LUMENLOOP_ALLOWANCE_READ_OPS = new Set([
  "documents_search", "funding_search", "knowledge_search", "projects_search"
]);

export const DEFERRED_LUMENLOOP_OPS = new Set([
  "activity_metrics_get",
  "comments_list",
  "projects_readings_list",
  "signals_get"
]);

// The caller's tool list and exclusions together name the external wire surface.
// Retired names remain guard targets in case upstream prose still names them.
export const EXCLUDED_LUMENLOOP_OPS = new Set([
  "account_authority_get",
  "account_budget_request",
  "account_connections_calls_list",
  "account_connections_list",
  "account_connections_revoke",
  "account_get",
  "account_keys_create",
  "account_keys_list",
  "account_keys_revoke",
  "account_keys_update",
  "account_projects_list",
  "account_sessions_list",
  "account_sessions_revoke",
  "account_usage_get",
  "account_webhook_get",
  "account_webhook_set",
  "account_webhook_unset",
  "activity_metrics_get",
  "asks_get",
  "asks_list",
  "asks_update",
  "asks_withdraw",
  "assistant_ask",
  "assistant_cancel",
  "assistant_get",
  "assistant_list",
  "assistant_tools_get",
  "assistant_tools_list",
  "assistant_tools_manifest_get",
  "comments_list",
  "documents_confirm",
  "documents_hide",
  "documents_placeholders_preview",
  "documents_propose",
  "documents_report",
  "documents_suggest",
  "documents_unhide",
  "documents_vote",
  "funding_suggest",
  "knowledge_confirm",
  "knowledge_hide",
  "knowledge_propose",
  "knowledge_report",
  "knowledge_suggest",
  "knowledge_unhide",
  "knowledge_vote",
  "projects_activity_list",
  "projects_analytics_get",
  "projects_confirm",
  "projects_consent_list",
  "projects_consent_set",
  "projects_coverage_propose",
  "projects_images_refresh",
  "projects_images_resolve",
  "projects_images_upload",
  "projects_items_get",
  "projects_items_list",
  "projects_items_propose",
  "projects_notes_list",
  "projects_ownership_request",
  "projects_propose",
  "projects_readings_list",
  "projects_records_propose",
  "projects_report",
  "projects_structure_suggest",
  "projects_suggest",
  "projects_tokens_history_get",
  "projects_update",
  "projects_vote",
  "projects_workspace_get",
  "research_ask",
  "research_datasets_create",
  "research_get",
  "research_list",
  "research_packs_create",
  "research_request",
  "research_writeups_create",
  "signals_get",
  "team_add",
  "team_list",
  "team_promote",
  "team_remove",
  "uploads_create",
  "list_my_research",
  "request_research",
  "research_result"
]);

export function lumenloopOpExcluded(tool) {
  return !(
    ADMITTED_LUMENLOOP_OPS.has(tool.name) &&
    tool.partner_stub !== true &&
    tool.listed_in_public_catalog === true &&
    tool.annotations?.readOnlyHint === true &&
    tool.async_flow == null &&
    (tool.spend === "none" || tool.spend === "allowance")
  );
}

export function isLumenloopOpSearchable(name) {
  return !SEARCHABLE_FALSE_LUMENLOOP_OPS.has(name);
}

// Excluded Scout endpoints (exact method+path, defined in src/policy/scout-exposure.ts):
//  POST /api/feedback                 submits feedback upstream
//  GET  /api/feedback                 dead end without POST; names scout.submitFeedback (ADR-0003)
//  POST /api/partners/submit-listing  creates a draft partner account / claim request
//  POST /api/partners/assistant       logs surfaced partners as leads; use scout.getPartners
//  POST /api/partners/onboard         upstream x-side-effecting; no approval/budget gate
//  POST /api/partners/match           no observed call succeeds (sls-123); use scout.getPartners
export {
  EXCLUDED_SCOUT_OPERATIONS,
  EXCLUDED_SCOUT_OPS,
  EXCLUDED_SCOUT_PATHS,
  NON_EXPOSED_SCOUT_OP_NAMES,
  OPTIONAL_EXCLUDED_SCOUT_OPERATIONS,
  SCOUT_PATHS_ABSENT_FROM_SPEC,
  findExcludedScoutPath
} from "../src/policy/scout-exposure.ts";

// Raw connector setup and contributor workflows do not fit sandbox execute.
// These unpinned skill IDs remain scrub and emitted-text guard targets.
export const RETIRED_ONBOARDING_SKILLS = new Set([
  "lumenloop-mcp-connect",
  "lumenloop-search-then-contribute"
]);

export const RETIRED_PARTNER_ONBOARDING_SKILLS = new Set([
  "lumenloop-api-billing",
  "lumenloop-api-connect",
  "lumenloop-api-integrate",
  "lumenloop-api-keys",
  "lumenloop-api-query",
  "lumenloop-api-quickstart",
  "lumenloop-api-research"
]);

export const SKILL_EXPOSURE_CLASSIFICATION_VALUES = new Set(["internal-guidance", "removed"]);

/**
 * Audit ledger for non-exposed Lumenloop onboarding skills (not emitted).
 * - internal-guidance: raw body stays unexposed; safe lessons may be distilled into Raven-owned text.
 * - removed: partner-tier body absent from this public repo; retained only as scrub targets.
 */
export const SKILL_EXPOSURE_CLASSIFICATIONS = [
  {
    id: "lumenloop-mcp-connect",
    classification: "internal-guidance",
    source: "public lumenloop/lumenloop-skills repository (unpinned)",
    rationale:
      "Connector setup, bearer-token, and raw MCP tool-map instructions are misleading inside Raven execute; any reusable lesson must be distilled into Raven-owned sandbox/search guidance.",
    emittedSurface: "none"
  },
  {
    id: "lumenloop-search-then-contribute",
    classification: "internal-guidance",
    source: "Lumenloop public skill catalog (unpinned)",
    rationale:
      "Read-before-contribution guidance is reusable, but the raw workflow also teaches upstream writes unavailable in Raven execute.",
    emittedSurface: "none"
  },
  ...[...RETIRED_PARTNER_ONBOARDING_SKILLS].map((id) => ({
    id,
    classification: "removed",
    source: "partner-tier lumenloop-api skill",
    rationale:
      "Partner-tier onboarding bodies stay out of the public repo. Their IDs are retained as scrub targets.",
    emittedSurface: "none"
  }))
];

export const SKILL_EXPOSURE_CLASSIFICATION_BY_ID = new Map(
  SKILL_EXPOSURE_CLASSIFICATIONS.map((entry) => [entry.id, entry])
);

// Shared with read-time skill scrubbing in src/skills/scrub.ts.
export {
  scrubNonExposedRefs,
  scrubRetiredSkillRefs,
  RETIRED_SKILL_REF_RE
} from "../src/skills/scrub.ts";
