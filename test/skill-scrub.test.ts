import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadSkillTexts } from "../scripts/lib/skill-mirror.mjs";
import { EXCLUDED_SCOUT_PATHS, findExcludedScoutPath } from "../src/policy/scout-exposure.ts";
import {
  RETIRED_SKILL_REF_RE,
  scrubNonExposedRefs,
  scrubRetiredSkillRefs
} from "../src/skills/scrub.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The excluded path the filter names when it rejects `text`. */
function rejectedPath(text: string): string | undefined {
  try {
    scrubNonExposedRefs(text, "fixture/SKILL.md");
  } catch (e) {
    const message = (e as Error).message;
    expect(message).toContain("fixture/SKILL.md");
    return /^Excluded Scout path (\S+) is named in /.exec(message)?.[1];
  }
  return undefined;
}

describe("skill-body exposure filter", () => {
  it.each([...EXCLUDED_SCOUT_PATHS])("rejects text that names %s and names the path", (path) => {
    expect(rejectedPath(`Call ${path} for more.`)).toBe(path);
  });

  it("rejects an excluded path in every Markdown shape instead of rewriting around it", () => {
    for (const text of [
      "## GET /api/verify\nCheck a claim.",
      "| Path | Purpose |\n| --- | --- |\n| `/api/verify` | Check a claim |",
      "- Keep this item.\n- Call `/api/verify`.",
      "> `/api/verify` checks a claim.",
      "Run this:\n```sh\ncurl https://example.test/api/verify\n```",
      "Use `/api/status` or `/api/verify`. Keep this sentence."
    ]) {
      expect(rejectedPath(text), text).toBe("/api/verify");
    }
  });

  it("rejects a templated path written as a template or with a concrete value", () => {
    for (const reference of [
      "/api/hackathons/builds/{id}",
      "/api/hackathons/builds/:id",
      "/api/hackathons/builds/dorahacks-buidl-12"
    ]) {
      expect(rejectedPath(`Fetch ${reference} for detail.`), reference).toBe("/api/hackathons/builds/{id}");
    }
  });

  it("rejects percent-encoded, mixed-case, query-string, and trailing-slash forms", () => {
    for (const [reference, path] of [
      ["/api/hackathons%2Freview", "/api/hackathons/review"],
      ["%2Fapi%2Fverify", "/api/verify"],
      ["/API/HACKATHONS/ANALYZE", "/api/hackathons/analyze"],
      ["/api/repos?limit=1", "/api/repos"],
      ["/api/feedback/", "/api/feedback"]
    ] as const) {
      expect(rejectedPath(`Call ${reference} now.`), reference).toBe(path);
    }
  });

  it("returns text that names only exposed sibling and child paths byte-identical", () => {
    const text = [
      "## GET /api/repos/search",
      "",
      "| Path | Purpose |",
      "| --- | --- |",
      "| `/api/repos/search` | Curated view |",
      "| `/api/repos/explain` | Explanation |",
      "",
      "- Keep `/api/repos-extra` and `/api/repository`.",
      "- Keep `/api/hackathons/builds?q=defi` and `/api/partners?type=anchor`.",
      "",
      "> Two  spaces and a trailing space stay. ",
      "",
      "```sh",
      "curl https://example.test/api/status",
      "```",
      ""
    ].join("\n");
    expect(scrubNonExposedRefs(text, "clean fixture")).toBe(text);
  });

  it("drops NG onboarding skill references from list items and rejects one outside a list item", () => {
    const text = [
      "- Keep this.",
      "- Read [the contributor guide](../lumenloop-search-then-contribute/SKILL.md).",
      "  Its workflow includes writes.",
      "- Start with lumenloop-api-quickstart.",
      "- Keep this too."
    ].join("\n");
    expect(scrubRetiredSkillRefs(text, "retired fixture")).toBe("- Keep this.\n- Keep this too.");
    expect(scrubNonExposedRefs(text, "retired fixture")).toBe("- Keep this.\n- Keep this too.");
    expect(() => scrubNonExposedRefs("See lumenloop-search-then-contribute.", "retired fixture"))
      .toThrow(/Non-exposed skill reference/);
  });

  it("checks for excluded paths after the retired-skill scrub", () => {
    const retiredItem = "- Use lumenloop-api-quickstart with /api/verify.";
    expect(scrubNonExposedRefs(`- Keep this.\n${retiredItem}`, "order fixture")).toBe("- Keep this.");
    expect(rejectedPath(`- Call /api/verify.\n${retiredItem}`)).toBe("/api/verify");
  });

  it("passes every pinned skill file, changing only what the retired-skill scrub removes", async () => {
    const manifest = JSON.parse(
      readFileSync(join(ROOT, "ecosystem-skills", "MANIFEST.json"), "utf8")
    );

    const selected = await loadSkillTexts(manifest);
    expect(selected.size).toBeGreaterThan(0);
    for (const [key, file] of selected) {
      const scrubbed = scrubNonExposedRefs(file.text, key);
      expect(scrubbed, key).toBe(scrubRetiredSkillRefs(file.text, key));
      expect(findExcludedScoutPath(scrubbed), key).toBeNull();
      expect(RETIRED_SKILL_REF_RE.test(scrubbed), key).toBe(false);
    }
  });
});
