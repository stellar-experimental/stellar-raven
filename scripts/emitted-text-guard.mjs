/**
 * Allowlist-free ADR-0003 emitted-text guard shared across catalog, super-spec, and
 * demo emitters (backed by scripts/exposure.mjs).
 * Rejects excluded Lumenloop/Scout op names and paths, and retired-skill refs.
 * Full `service.op` allowlist checking stays in scripts/build-catalog.mjs (`assertNoNonExposedRefs`).
 */
import {
  EXCLUDED_LUMENLOOP_OPS,
  NON_EXPOSED_SCOUT_OP_NAMES,
  RETIRED_SKILL_REF_RE,
  findExcludedScoutPath
} from "./exposure.mjs";

// Share the runtime scrub pattern instead of maintaining another retired-id list.
const RETIRED_SKILL_RE = RETIRED_SKILL_REF_RE;
const SCOUT_NAME_SPELLINGS = [...NON_EXPOSED_SCOUT_OP_NAMES].flatMap((name) => [
  name, name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase()
]);
const EXCLUDED_SCOUT_NAME_RE = new RegExp(`\\b(?:${SCOUT_NAME_SPELLINGS.join("|")})\\b`, "i");
const EXCLUDED_LUMENLOOP_NAMES = [...EXCLUDED_LUMENLOOP_OPS].join("|");
const EXCLUDED_LUMENLOOP_REFERENCE_RE = new RegExp(
  `(?:\\blumenloop\\.|(?:/api)?/v1/tools/)(?:${EXCLUDED_LUMENLOOP_NAMES})\\b`, "i"
);
const EXCLUDED_LUMENLOOP_RE = new RegExp(`\\b(?:${EXCLUDED_LUMENLOOP_NAMES})\\b`, "i");

// Service-callable tokens ("scout.getPartners"); the lookbehind skips dotted
// prefixes so skill ids like "skills.stellar-dev.<name>" never match, and
// TLD-shaped tokens ("lumenloop.com" in prose URLs) are ignored.
const CALLABLE_TOKEN_RE = /(?<![.\w])(?:lumenloop|scout|stellarDocs|stellarOrg)\.[A-Za-z_]\w*/g;
const CALLABLE_IGNORED_TLDS = new Set(["com", "org", "net", "io", "xyz", "dev", "app", "buzz"]);

/**
 * Reject any `service.op` callable token in `text` that is not in `exposedOpIds`
 * (ignoring prose domain TLDs like `lumenloop.com`).
 */
export function assertNoNonExposedCallableRefs(text, exposedOpIds, label, hint) {
  for (const token of text.match(CALLABLE_TOKEN_RE) ?? []) {
    if (CALLABLE_IGNORED_TLDS.has(token.split(".")[1])) continue;
    if (!exposedOpIds.has(token)) {
      throw new Error(
        `ADR-0003 leak: ${label} emits a reference to non-exposed operation "${token}" — ${hint}`
      );
    }
  }
}

/**
 * Throw with a precise message naming the offending reference and `label`
 * if `text` leaks a non-exposed op or retired skill; otherwise return.
 */
export function assertNoNonExposedRefsInText(text, label) {
  const scoutNameMatch = text.match(EXCLUDED_SCOUT_NAME_RE);
  if (scoutNameMatch) {
    throw new Error(
      `ADR-0003 leak: ${label} emits an excluded scout operation name ` +
        `(${scoutNameMatch[0]}) — scrub or rewrite the source text in scripts/description-notes.mjs.`
    );
  }
  const referenceMatch = text.match(EXCLUDED_LUMENLOOP_REFERENCE_RE);
  if (referenceMatch) {
    throw new Error(
      `ADR-0003 leak: ${label} emits a reference to non-exposed operation ` +
        `"${referenceMatch[0]}" — scrub or rewrite the source text (scripts/description-notes.mjs / ` +
        `scripts/exposure.mjs).`
    );
  }
  // Share the runtime path matcher (case-insensitive, percent-decoded,
  // boundary-checked over EXCLUDED_SCOUT_PATHS including SCOUT_PATHS_ABSENT_FROM_SPEC).
  const excludedPath = findExcludedScoutPath(text);
  if (excludedPath) {
    throw new Error(
      `ADR-0003 leak: ${label} emits excluded scout endpoint path "${excludedPath}" — ` +
        `if it came from an exposed OPERATION's description, add the clause to ` +
        `SCOUT_DESCRIPTION_SCRUBS in scripts/description-notes.mjs. That scrub is keyed by ` +
        `operationId and cannot reach COMPONENT prose: a component describing only an excluded ` +
        `op should be unreachable and pruned by build-super-spec.mjs, and a reachable ` +
        `component whose description names the path needs the text fixed at the source.`
    );
  }
  if (RETIRED_SKILL_RE.test(text)) {
    throw new Error(
      `ADR-0003 leak: ${label} emits a retired-skill reference — ` +
        `scrubNonExposedRefs missed it; see scripts/exposure.mjs.`
    );
  }
  const bareMatch = text.match(EXCLUDED_LUMENLOOP_RE);
  if (bareMatch) {
    throw new Error(
      `ADR-0003 leak: ${label} emits an excluded lumenloop tool name ` +
        `(${bareMatch[0]}) — the exclusion in scripts/exposure.mjs ` +
        `must take its cross-references with it.`
    );
  }
}
