/**
 * Standing guard that third-party skill bodies, section prose, and body-derived keywords
 * stay out of committed artifacts; only upstream pin addresses, slugs, frontmatter descriptions,
 * verbatim section headings, and single-line companion-file titles commit.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadManifest, type Catalog } from "../src/catalog/search.ts";
import { loadSkillTexts } from "../scripts/lib/skill-mirror.mjs";
import { extractSkillSections, parseFrontmatter } from "../scripts/lib/skill-markdown.mjs";
import { scrubNonExposedRefs } from "../scripts/exposure.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const catalog: Catalog = loadManifest(
  JSON.parse(readFileSync(join(ROOT, "catalog", "manifest.json"), "utf8"))
);
const skillEntries = catalog.entries.filter((e) => e.service === "skills");

describe("skill bodies are not vendored", () => {
  it("keeps no copy of upstream skill files in the repo or the Worker bundle", () => {
    expect(existsSync(join(ROOT, "ecosystem-skills", "skills"))).toBe(false);
    expect(existsSync(join(ROOT, "src", "skills", "bundle.json"))).toBe(false);
  });

  it("addresses every ## section by verbatim heading from the scrubbed pinned SKILL.md — never a body excerpt", async () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, "ecosystem-skills", "MANIFEST.json"), "utf8"));
    const skillTexts = await loadSkillTexts(manifest);
    const expectedHeadings = new Map<string, string>();
    for (const source of manifest.sources) {
      for (const skill of source.skills) {
        const key = `${source.id}/${skill.name}/SKILL.md`;
        const loaded = skillTexts.get(key);
        expect(loaded, `missing pinned bytes for ${key}`).toBeDefined();
        const { body } = parseFrontmatter(scrubNonExposedRefs(loaded!.text, key));
        for (const { heading, slug } of extractSkillSections(body)) {
          expectedHeadings.set(`skills.${source.id}.${skill.name}#${slug}`, heading);
        }
      }
    }

    const sections = skillEntries.filter(
      (e) => e.kind === "skill-section" && !e.id.includes("#file:")
    );
    expect(sections.length).toBeGreaterThan(50);
    for (const e of sections) {
      const heading = expectedHeadings.get(e.id);
      expect(typeof heading, e.id).toBe("string");
      // The description IS the heading: no first-paragraph excerpt trailing it, and no duplicate transport.section copy.
      expect(e.description, e.id).toBe(heading);
      expect(e.transport, e.id).not.toHaveProperty("section");
    }
  });

  it("carries no body-derived keyword bags on any skill entry", () => {
    for (const e of skillEntries) {
      expect(e.keywords, `${e.id} carries body-derived keywords`).toBeUndefined();
    }
  });

  it("keeps every companion-file entry to a single-line title", () => {
    for (const e of skillEntries.filter((x) => x.id.includes("#file:"))) {
      expect(e.description.includes("\n"), e.id).toBe(false);
      expect(e.description.length, e.id).toBeLessThanOrEqual(120);
    }
  });

  it("holds the committed skills-derived text to a routing-descriptions budget", () => {
    // Budget canary: only skill frontmatter descriptions and section headings should commit
    // (research/decisions/0005-skills-form-sections-out-of-search.md).
    const bytes = skillEntries.reduce((n, e) => n + e.description.length, 0);
    expect(bytes).toBeLessThan(16_000);
  });
});
