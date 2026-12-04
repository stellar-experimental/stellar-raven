/**
 * Non-exposed reference filter shared by catalog builders (`scripts/exposure.mjs`) and
 * runtime skill reads (`src/skills/source.ts`) so advertised sections and served bodies match.
 * Removes list items that reference retired skills, then fails closed: text that still names an
 * excluded Scout path is never rewritten, it stops the build or read.
 */
import { findExcludedScoutPath } from "../policy/scout-exposure.ts";

/**
 * Skill sources that left the pin set (ADR-0012). A qualified Raven id under one of them names a
 * skill no caller can read. Remove a source here in the change that pins it again.
 */
export const RETIRED_SKILL_SOURCES = [
  "lumenloop",
  "openzeppelin-stellar",
  "stellar-light",
  "trustless-work"
] as const;

/**
 * Matches any reference to a non-exposed skill in prose or a relative markdown
 * link (`../lumenloop-mcp-connect/SKILL.md`, "lumenloop-api-query"), and any
 * qualified id under a retired source (`skills.<source>.<skill>`, with or without
 * a `#section` or `#file:` suffix). A publisher's name alone ("OpenZeppelin",
 * "Lumenloop") is not a reference and does not match. The
 * stellar-developer-activity id is internal-guidance only; Scout upstream links
 * it as a companion skill, but ADR-0003 says non-exposed ids cannot appear in
 * emitted model-facing text.
 */
export const RETIRED_SKILL_REF_RE = new RegExp(
  "lumenloop-api-[a-z]+|lumenloop-mcp-connect|lumenloop-search-then-contribute|stellar-developer-activity|" +
    `skills\\.(?:${RETIRED_SKILL_SOURCES.join("|")})\\.[a-z0-9]`
);

export function scrubRetiredSkillRefs(text: string, context: string): string {
  if (!RETIRED_SKILL_REF_RE.test(text)) return text;
  const lines = text.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!/^\s*[-*] /.test(line)) {
      out.push(line);
      continue;
    }
    // Collect the full list item: the bullet line plus indented, non-bullet,
    // non-blank continuation lines.
    const item = [line];
    let j = i + 1;
    while (j < lines.length && /^\s+\S/.test(lines[j] ?? "") && !/^\s*[-*] /.test(lines[j] ?? "")) {
      item.push(lines[j] ?? "");
      j++;
    }
    if (!RETIRED_SKILL_REF_RE.test(item.join("\n"))) out.push(...item);
    i = j - 1;
  }
  const scrubbed = out.join("\n");
  if (RETIRED_SKILL_REF_RE.test(scrubbed)) {
    throw new Error(
      `Non-exposed skill reference survives outside a markdown list item in ${context} — ` +
        `an upstream re-sync changed the reference shape; extend scrubRetiredSkillRefs ` +
        `in src/skills/scrub.ts so the leak cannot be emitted.`
    );
  }
  return scrubbed;
}

/**
 * Apply every model-facing exposure filter. Text that names no retired skill and no excluded Scout
 * path returns byte-identical.
 */
export function scrubNonExposedRefs(text: string, context: string): string {
  const scrubbed = scrubRetiredSkillRefs(text, context);
  const excludedPath = findExcludedScoutPath(scrubbed);
  if (excludedPath !== null) {
    throw new Error(
      `Excluded Scout path ${excludedPath} is named in ${context}. Raven does not expose it ` +
        `(src/policy/scout-exposure.ts) and does not rewrite the text around it: handle the ` +
        `reference in a reviewed change before this text is built or served.`
    );
  }
  return scrubbed;
}
