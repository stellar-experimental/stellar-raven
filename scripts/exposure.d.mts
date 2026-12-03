// Ambient declaration for exposure.mjs (plain JS, no build step) so TS test
// files can import its exclusion data directly under `tsc --noEmit`. Keep in
// sync with the exported surface of exposure.mjs.
import type { ScrubOptions } from "../src/skills/scrub.ts";

export const LUMENLOOP_ACCOUNT_OP_RE: RegExp;
export const ADMITTED_LUMENLOOP_OPS: Set<string>;
export const SEARCHABLE_FALSE_LUMENLOOP_OPS: Set<string>;
export const LUMENLOOP_METERED_READ_OPS: Set<string>;
export const DEFERRED_LUMENLOOP_OPS: Set<string>;
export const EXCLUDED_LUMENLOOP_OPS: Set<string>;
export function lumenloopOpExcluded(tool: {
  name: string;
  partner_stub?: boolean;
  listed_in_public_catalog?: boolean;
  annotations?: { readOnlyHint?: boolean };
  async_flow?: unknown;
  metered?: boolean;
}): boolean;
export function isLumenloopOpSearchable(name: string): boolean;
export const EXCLUDED_SCOUT_OPS: Set<string>;
export const EXCLUDED_SCOUT_OPERATIONS: Map<string, string>;
export const EXCLUDED_SCOUT_PATHS: Set<string>;
export const NON_EXPOSED_SCOUT_OP_NAMES: Set<string>;
export const OPTIONAL_EXCLUDED_SCOUT_OPERATIONS: Map<string, string>;
export const SCOUT_PATHS_ABSENT_FROM_SPEC: Set<string>;
export function findExcludedScoutPath(text: string): string | null;
export const RETIRED_ONBOARDING_SKILLS: Set<string>;
export const RETIRED_PARTNER_ONBOARDING_SKILLS: Set<string>;
export const RETIRED_SKILL_REF_RE: RegExp;
export const SKILL_EXPOSURE_CLASSIFICATION_VALUES: Set<string>;
export const SKILL_EXPOSURE_CLASSIFICATIONS: Array<{
  id: string;
  classification: "internal-guidance" | "removed";
  source: string;
  rationale: string;
  emittedSurface: "none";
}>;
export const SKILL_EXPOSURE_CLASSIFICATION_BY_ID: Map<
  string,
  {
    id: string;
    classification: "internal-guidance" | "removed";
    source: string;
    rationale: string;
    emittedSurface: "none";
  }
>;
export function scrubRetiredSkillRefs(text: string, context: string): string;
export function scrubNonExposedRefs(text: string, context: string, options?: ScrubOptions): string;
