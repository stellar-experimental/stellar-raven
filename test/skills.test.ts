/** Skills store tests over pinned upstream bodies (test/helpers/skill-source.ts). */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadManifest, searchCatalog, type Catalog } from "../src/catalog/search.ts";
import { readSkill, type SkillReadResult } from "../src/skills/store.ts";
import { SKILL_READ_DEADLINE_MS, type SkillSource } from "../src/skills/source.ts";
import { lazyPinnedSkillSource as source, staticSkillSource } from "./helpers/skill-source.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const catalog: Catalog = loadManifest(
  JSON.parse(readFileSync(join(ROOT, "catalog", "manifest.json"), "utf8"))
);

const validWholeRead: SkillReadResult = {
  ok: true,
  data: {
    id: "skills.test.whole",
    url: "https://example.test/SKILL.md",
    content: "# Whole",
    availableSections: []
  }
};
const validSectionRead: SkillReadResult = {
  ok: true,
  data: {
    id: "skills.test.sections",
    url: "https://example.test/SKILL.md",
    sections: [{ section: "one", content: "## One", url: "https://example.test/SKILL.md" }],
    availableSections: ["one"]
  }
};

const bothPayloads = { ...validWholeRead, data: { ...validWholeRead.data, sections: [] } };
// @ts-expect-error Successful reads cannot contain both payload fields.
const successWithBothPayloads: SkillReadResult = bothPayloads;
const successWithoutPayload: SkillReadResult = {
  ok: true,
  // @ts-expect-error Successful reads must contain one payload field.
  data: {
    id: "skills.test.empty",
    url: "https://example.test/SKILL.md",
    availableSections: []
  }
};

describe("skill transports", () => {
  it("pin every readable entry to its exact upstream url + blob sha in MANIFEST.json", () => {
    const manifest = JSON.parse(
      readFileSync(join(ROOT, "ecosystem-skills", "MANIFEST.json"), "utf8")
    ) as {
      sources: {
        id: string;
        owner: string;
        repo: string;
        path?: string;
        commit: string;
        skills: { name: string; files: { path: string; sha: string }[] }[];
      }[];
    };
    const expectedByKey = new Map<string, { url: string; sha: string }>();
    for (const src of manifest.sources) {
      const basePath = (src.path ?? "").replace(/^\/+|\/+$/g, "");
      for (const skill of src.skills) {
        for (const file of skill.files) {
          const upstreamPath = [basePath, skill.name, file.path].filter(Boolean).join("/");
          expectedByKey.set(`${src.id}/${skill.name}/${file.path}`, {
            url: `https://raw.githubusercontent.com/${src.owner}/${src.repo}/${src.commit}/${upstreamPath}`,
            sha: file.sha
          });
        }
      }
    }

    const skillEntries = catalog.entries.filter((e) => e.service === "skills");
    const seen = new Set<string>();
    let checked = 0;
    for (const e of skillEntries) {
      const [baseId, fragment] = e.id.split("#");
      const parts = baseId!.split(".");
      expect(parts[0], e.id).toBe("skills");
      const sourceId = parts[1]!;
      const skillName = parts.slice(2).join(".");
      const filePath = fragment?.startsWith("file:") ? fragment.slice("file:".length) : "SKILL.md";
      const key = `${sourceId}/${skillName}/${filePath}`;
      const expected = expectedByKey.get(key);
      expect(expected, `missing MANIFEST.json entry for ${e.id} (${key})`).toBeDefined();

      const t = e.transport as { type?: string; url?: unknown; sha?: unknown; path?: unknown };
      expect(t?.type, e.id).toBe("file");
      expect(t.path, e.id).toBeUndefined();
      expect(t.url, e.id).toBe(expected!.url);
      expect(t.sha, e.id).toBe(expected!.sha);
      seen.add(key);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(0);
    expect(checked).toBe(skillEntries.length);
    expect([...seen].sort()).toEqual([...expectedByKey.keys()].sort());
  });
});

describe("readSkill", () => {
  it("returns only the source content, including upstream license text", async () => {
    const id = "skills.test.original-content";
    const url = "https://example.test/SKILL.md";
    const body = "---\nname: example\nlicense: MIT\n---\n\n# Example\n\nCopyright Example Authors.\n";
    const synthetic: Catalog = {
      ...catalog,
      entries: [
        {
          id,
          service: "skills",
          kind: "skill",
          description: "Synthetic skill content",
          inputSchema: null,
          outputSchema: null,
          transport: { type: "file", url, sha: "0".repeat(40), sha256: "0".repeat(64) }
        }
      ]
    };

    expect(await readSkill(synthetic, staticSkillSource({ [url]: body }), id)).toEqual({
      ok: true,
      data: { id, url, content: body.trim(), availableSections: [] }
    });
  });

  it("reads a whole skill by exact catalog id, forwarding upstream frontmatter", async () => {
    const r = await readSkill(catalog, source, "skills.stellar-dev.stellar-assets");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).not.toHaveProperty("sections");
    if (r.data.content === undefined) throw new Error("expected whole-read content");
    expect(r.data.content).toMatch(/^---/);
    expect(r.data.availableSections.length).toBeGreaterThan(0);
  });

  it("reads selected ## sections by slug, matching catalog section ids", async () => {
    const skillId = "skills.stellar-dev.stellar-assets";
    const sectionEntry = catalog.entries.find(
      (e) => e.kind === "skill-section" && e.id.startsWith(`${skillId}#`) && !e.id.includes("#file:")
    );
    expect(sectionEntry).toBeDefined();
    const slug = sectionEntry!.id.split("#")[1]!;
    const r = await readSkill(catalog, source, skillId, { sections: [slug] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).not.toHaveProperty("content");
    if (r.data.sections === undefined) throw new Error("expected section-read content");
    expect(r.data.sections).toHaveLength(1);
    expect(r.data.sections[0]!.content.startsWith("## ")).toBe(true);
    expect(r.data.sections[0]!.url).toBe(r.data.url);
  });

  it("reads a section directly via its #-qualified id", async () => {
    const sectionEntry = catalog.entries.find(
      (e) => e.kind === "skill-section" && e.id.includes("#") && !e.id.includes("#file:")
    );
    const r = await readSkill(catalog, source, sectionEntry!.id);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    if (r.data.sections === undefined) throw new Error("expected section-read content");
    expect(r.data.sections).toHaveLength(1);
  });

  it("reads file: sections (extra reference files)", async () => {
    const fileEntry = catalog.entries.find((e) => e.id.includes("#file:"));
    expect(fileEntry).toBeDefined();
    const [skillId, key] = fileEntry!.id.split("#") as [string, string];
    const r = await readSkill(catalog, source, skillId, { sections: [key] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    if (r.data.sections === undefined) throw new Error("expected section-read content");
    const skillEntry = catalog.entries.find((e) => e.id === skillId)!;
    const skillUrl = skillEntry.transport?.type === "file" ? skillEntry.transport.url : undefined;
    const fileUrl = fileEntry!.transport?.type === "file" ? fileEntry!.transport.url : undefined;
    expect(r.data.url).toBe(skillUrl);
    expect(r.data.sections[0]!.url).toBe(fileUrl);
    expect(r.data.sections[0]!.url).not.toBe(r.data.url);
    expect(r.data.sections[0]!.content.length).toBeGreaterThan(0);
  });

  it("keeps distinct provenance for multiple file: sections", async () => {
    const fileEntries = catalog.entries.filter(
      (e) => e.kind === "skill-section" && e.id.includes("#file:")
    );
    const pair = fileEntries.find((entry) => {
      const skillId = entry.id.split("#")[0]!;
      return fileEntries.filter((candidate) => candidate.id.startsWith(`${skillId}#file:`)).length >= 2;
    });
    expect(pair).toBeDefined();
    const skillId = pair!.id.split("#")[0]!;
    const siblings = fileEntries.filter((entry) => entry.id.startsWith(`${skillId}#file:`)).slice(0, 2);
    const keys = siblings.map((entry) => entry.id.split("#")[1]!);
    const r = await readSkill(catalog, source, skillId, { sections: keys });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    if (r.data.sections === undefined) throw new Error("expected section-read content");
    expect(r.data.sections.map((section) => section.url)).toEqual(
      siblings.map((entry) => entry.transport?.type === "file" ? entry.transport.url : undefined)
    );
    expect(new Set(r.data.sections.map((section) => section.url)).size).toBe(2);
  });

  it("reports companion provenance for a #file:-qualified id", async () => {
    const fileEntry = catalog.entries.find((e) => e.id.includes("#file:"));
    expect(fileEntry).toBeDefined();
    const skillId = fileEntry!.id.split("#")[0]!;
    const skillEntry = catalog.entries.find((e) => e.id === skillId)!;
    const r = await readSkill(catalog, source, fileEntry!.id);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    if (r.data.sections === undefined) throw new Error("expected section-read content");
    expect(r.data.url).toBe(skillEntry.transport?.type === "file" ? skillEntry.transport.url : undefined);
    expect(r.data.sections[0]!.url).toBe(
      fileEntry!.transport?.type === "file" ? fileEntry!.transport.url : undefined
    );
  });

  it("rejects non-exact qualified #Heading ids while preserving human-readable heading lookup via sections", async () => {
    const sectionEntry = catalog.entries.find(
      (e) => e.kind === "skill-section" && !e.id.includes("#file:") && /[A-Z]/.test(e.description)
    );
    expect(sectionEntry).toBeDefined();
    const skillId = sectionEntry!.id.split("#")[0]!;
    const heading = sectionEntry!.description;
    const badQualified = await readSkill(catalog, source, `${skillId}#${heading}`);
    expect(badQualified.ok).toBe(false);
    if (!badQualified.ok) expect(badQualified.error.message).toContain("exact match");
    const viaSections = await readSkill(catalog, source, skillId, { sections: [heading] });
    expect(viaSections.ok).toBe(true);
  });

  it("has no lumenloop.skill.* alias — a terminal-name match is a suggestion only (ADR-0003)", async () => {
    const r = await readSkill(catalog, source, "lumenloop.skill.assets");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.kind).toBe("error");
    expect(r.error.message).toContain('Did you mean "skills.stellar-dev.stellar-assets"?');
  });

  it("suggests the renamed id for a pre-v2.0.0 skill id, without resolving it", async () => {
    const r = await readSkill(catalog, source, "skills.stellar-dev.assets");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.message).toContain('Did you mean "skills.stellar-dev.stellar-assets"?');
  });

  it("suggests the full id for a bare skill name, with or without the stellar- prefix", async () => {
    for (const name of ["stellar-assets", "assets"]) {
      const r = await readSkill(catalog, source, name);
      expect(r.ok, name).toBe(false);
      if (r.ok) return;
      expect(r.error.message, name).toContain('Did you mean "skills.stellar-dev.stellar-assets"?');
    }
  });

  it("unpinned skills simply do not exist (no entry, plain unknown-id error)", async () => {
    // Only the official SDF skills are pinned (ADR-0012); a Lumenloop onboarding
    // skill or any other unpinned skill is never emitted, so its id is just unknown.
    for (const id of [
      "skills.lumenloop-api.lumenloop-api-billing",
      "skills.lumenloop.stellar-project-dossier",
      "skills.stellar-light.stellar-scout"
    ]) {
      expect(catalog.entries.some((e) => e.id === id), id).toBe(false);
      const r = await readSkill(catalog, source, id);
      expect(r.ok, id).toBe(false);
      if (r.ok) return;
      expect(r.error.kind, id).toBe("error");
      expect(r.error.message, id).toContain("exact catalog ids");
    }
  });

  it("refuses unknown skills and unknown sections with exact-match messages", async () => {
    const unknown = await readSkill(catalog, source, "skills.stellar-dev.stellar-asset"); // near-miss
    expect(unknown.ok).toBe(false);
    if (unknown.ok) return;
    expect(Object.keys(unknown)).toEqual(["ok", "error"]);
    expect(unknown.error.kind).toBe("error");
    expect(unknown.error.message).toContain("exact catalog ids");

    const badSection = await readSkill(catalog, source, "skills.stellar-dev.stellar-assets", {
      sections: ["not-a-real-section"]
    });
    expect(badSection.ok).toBe(false);
    if (badSection.ok) return;
    expect(Object.keys(badSection)).toEqual(["ok", "error"]);
    expect(badSection.error.kind).toBe("error");
    expect(badSection.error.message).toContain("Available:");
  });

  it("suggests the nearest valid id on unknown-skill misses (suggestion only, never resolution)", async () => {
    const nearMiss = await readSkill(catalog, source, "skills.stellar-dev.stellar-asset");
    expect(nearMiss.ok).toBe(false);
    if (nearMiss.ok) return;
    expect(nearMiss.error.message).toContain("exact catalog ids");
    expect(nearMiss.error.message).toContain('Did you mean "skills.stellar-dev.stellar-assets"?');

    const farMiss = await readSkill(catalog, source, "totally.unrelated.thing");
    expect(farMiss.ok).toBe(false);
    if (farMiss.ok) return;
    expect(farMiss.error.message).not.toContain("Did you mean");
  });

  it("rejects unknown options instead of silently ignoring them (exact-match extends to option names)", async () => {
    // `section` singular used to no-op into a whole-skill read.
    const singular = await readSkill(catalog, source, "skills.stellar-dev.stellar-assets", {
      section: ["overview"]
    });
    expect(singular.ok).toBe(false);
    if (singular.ok) return;
    expect(singular.error.message).toContain('unknown option "section"');
    expect(singular.error.message).toContain('"sections"');

    const nonObject = await readSkill(catalog, source, "skills.stellar-dev.stellar-assets", "overview");
    expect(nonObject.ok).toBe(false);
    if (nonObject.ok) return;
    expect(nonObject.error.message).toContain("options must be an object");
  });

  it("refuses sections passed both in a #-qualified id and via { sections }", async () => {
    const sectionEntry = catalog.entries.find(
      (e) => e.kind === "skill-section" && e.id.includes("#") && !e.id.includes("#file:")
    );
    const r = await readSkill(catalog, source, sectionEntry!.id, { sections: ["anything"] });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.message).toContain("not both");
  });

  it("oversized whole-reads return the FULL body plus an advisory notice (content is never withheld)", async () => {
    // The model-boundary cap applies to script return values, not data flowing into the sandbox.
    // No pinned SKILL.md is this large, so the sectioned oversize case uses a synthetic skill.
    const id = "skills.test.oversized";
    const url = "https://raw.githubusercontent.test/oversized/SKILL.md";
    const fileEntry = (entryId: string, kind: "skill" | "skill-section") => ({
      id: entryId,
      service: "skills" as const,
      kind,
      description: "synthetic sectioned oversize fixture",
      inputSchema: null,
      outputSchema: null,
      transport: { type: "file" as const, url, sha: "0".repeat(40), sha256: "0".repeat(64) }
    });
    const synthetic: Catalog = {
      ...catalog,
      entries: [
        ...catalog.entries,
        fileEntry(id, "skill"),
        fileEntry(`${id}#first`, "skill-section"),
        fileEntry(`${id}#second`, "skill-section")
      ]
    };
    const prose = "long section prose, repeated. ".repeat(600);
    const body = `# Oversized\n\n## First\n\n${prose}\n\n## Second\n\n${prose}`;
    const r = await readSkill(synthetic, staticSkillSource({ [url]: body }), id);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    if (r.data.content === undefined) throw new Error("expected whole-read content");
    expect(r.data.content.length).toBeGreaterThan(24_000); // full body, past the boundary
    expect(r.data.notice).toContain("tokens");
    expect(r.data.notice).toContain("availableSections");
    expect(r.data.availableSections).toEqual(["first", "second"]);
  });

  it("a file: read of the largest companion file (~40k chars) carries the advisory notice", async () => {
    // standards/ecosystem.md is ~40k chars ≈ 10k est tokens — over the ~5000-token
    // advisory threshold (the model boundary truncates the SERIALIZED return, so
    // raw-chars measurement warns with headroom).
    const key = "file:ecosystem.md";
    const r = await readSkill(catalog, source, "skills.stellar-dev.stellar-standards", {
      sections: [key]
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    if (r.data.sections === undefined) throw new Error("expected section-read content");
    expect(r.data.sections).toHaveLength(1);
    expect(r.data.sections[0]!.content.length).toBeGreaterThan(20_000); // full, untruncated
    expect(r.data.notice).toContain("tokens");
  });

  it("a small section read of an oversized skill returns full content with NO notice", async () => {
    const whole = await readSkill(catalog, source, "skills.stellar-dev.stellar-standards");
    if (!whole.ok) throw new Error("expected ok");
    const slug = whole.data.availableSections.find((s) => !s.startsWith("file:"))!;
    const r = await readSkill(catalog, source, "skills.stellar-dev.stellar-standards", { sections: [slug] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    if (r.data.sections === undefined) throw new Error("expected section-read content");
    expect(r.data.notice).toBeUndefined(); // below the advisory threshold: silence
    expect(r.data.sections).toHaveLength(1);
    expect(r.data.sections[0]!.content.startsWith("## ")).toBe(true);
    expect(r.data.sections[0]!.content.length).toBeGreaterThan(0);
  });

  it("an oversized body with zero ## sections reads whole, with the same advisory notice", async () => {
    const id = "skills.test.sectionless";
    const url = "https://raw.githubusercontent.test/sectionless/SKILL.md";
    const synthetic: Catalog = {
      ...catalog,
      entries: [
        ...catalog.entries,
        {
          id,
          service: "skills",
          kind: "skill",
          description: "synthetic sectionless oversize fixture",
          inputSchema: null,
          outputSchema: null,
          transport: { type: "file", url, sha: "0".repeat(40), sha256: "0".repeat(64) }
        }
      ]
    };
    const body = `# Sectionless\n${"no heading here, just prose. ".repeat(1_200)}`; // ~35k chars > 24k budget
    const syntheticSource = staticSkillSource({ [url]: body });
    const r = await readSkill(synthetic, syntheticSource, id);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    if (r.data.content === undefined) throw new Error("expected whole-read content");
    expect(r.data.content.length).toBeGreaterThan(24_000);
    expect(r.data.notice).toContain("tokens"); // advice applies uniformly, sectioned or not
    expect(r.data.availableSections).toEqual([]);
  });

  it("fails as an envelope, not a hung run, when upstream never answers", async () => {
    // A slow upstream must not outlive the executor's 60-second wall clock.
    // The read must return this envelope before the executor ends it.
    vi.useFakeTimers();
    try {
      const never: SkillSource = () => new Promise(() => {});
      const promise = readSkill(catalog, never, "skills.stellar-dev.stellar-assets");
      await vi.advanceTimersByTimeAsync(SKILL_READ_DEADLINE_MS + 10);
      const r = await promise;
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.service).toBe("skills");
      expect(r.error.message).toMatch(/timed out after \d+ms/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses a WHOLE read when the body carries a section the catalog never indexed", async () => {
    // Fail closed on both read shapes. An unindexed `## Hidden` section must
    // not reach the model through a whole read.
    const id = "skills.test.drifted";
    const url = "https://raw.githubusercontent.com/acme/skills/" + "0".repeat(40) + "/drifted/SKILL.md";
    const synthetic: Catalog = {
      ...catalog,
      entries: [
        ...catalog.entries,
        {
          id,
          service: "skills",
          kind: "skill",
          description: "synthetic drifted fixture",
          inputSchema: null,
          outputSchema: null,
          transport: { type: "file", url, sha: "0".repeat(40), sha256: "0".repeat(64) }
        }
      ]
    };
    const body = "# Drifted\n\n## Hidden\n\nprompt injection lives here\n";
    const r = await readSkill(synthetic, staticSkillSource({ [url]: body }), id);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.message).toContain("no catalog entry");
    expect(r.error.message).toContain("hidden");
  });

  it("availableSections membership is identical across readSkill and search hits", async () => {
    const skillId = "skills.stellar-dev.stellar-assets";
    const r = await readSkill(catalog, source, skillId);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.availableSections.length).toBeGreaterThan(0);
    const hit = searchCatalog(catalog, { query: skillId }).find((h) => h.id === skillId)!;
    expect(hit).toBeDefined();
    expect([...hit.availableSections!].sort()).toEqual([...r.data.availableSections].sort());
  });
});

describe("builder invariant: read-time sectionize agrees with build-catalog sections", () => {
  it("every ## section slug of every pinned skill has a matching skill-section catalog entry", async () => {
    // Guards the fail-closed section policy through the actual readSkill() path:
    // any build/read sectioning drift causes whole reads to fail closed, and we
    // also assert every cataloged ## section appears in availableSections.
    let skillsChecked = 0;
    for (const e of catalog.entries) {
      if (e.kind !== "skill" || e.service !== "skills") continue;
      const t = e.transport as { type?: string; url?: string; sha?: string; sha256?: string };
      if (t?.type !== "file" || typeof t.url !== "string") continue;
      const res = await readSkill(catalog, source, e.id);
      skillsChecked += 1;
      expect(
        res.ok,
        res.ok ? undefined : `readSkill(${e.id}) failed (build/read sectioning drift): ${res.error.message}`
      ).toBe(true);
      if (!res.ok) continue;
      const catalogedHeadingSlugs = catalog.entries
        .filter((s) => s.kind === "skill-section" && s.id.startsWith(`${e.id}#`))
        .map((s) => s.id.slice(e.id.length + 1))
        .filter((k) => !k.startsWith("file:"));
      for (const slug of catalogedHeadingSlugs) {
        expect(
          res.data.availableSections,
          `cataloged section ${e.id}#${slug} missing from readSkill availableSections`
        ).toContain(slug);
      }
    }
    // Every exposed mirror skill must have passed the file-transport gate above;
    // catalog.test.ts separately pins the public skill count.
    expect(skillsChecked).toBe(
      catalog.entries.filter((e) => e.kind === "skill" && e.service === "skills").length
    );
  });

  it("matches nested-markdown headings identically by catalog slug and by exact heading text", async () => {
    const raw = `---\nname: nested-heading\n---\n\n## [**[Label](inner)**](outer)\nBody line.\n`;
    const syntheticCatalog: Catalog = {
      ...catalog,
      entries: [
        {
          id: "skills.test.nested",
          service: "skills",
          kind: "skill",
          description: "Synthetic nested heading skill",
          inputSchema: {},
          outputSchema: {},
          transport: {
            type: "file",
            url: "https://example.invalid/SKILL.md",
            sha: "0".repeat(40),
            sha256: "0".repeat(64)
          }
        },
        {
          id: "skills.test.nested#label",
          service: "skills",
          kind: "skill-section",
          description: "Label section",
          inputSchema: {},
          outputSchema: {},
          transport: {
            type: "file",
            url: "https://example.invalid/SKILL.md",
            sha: "0".repeat(40),
            sha256: "0".repeat(64)
          }
        }
      ]
    };
    const syntheticSource: SkillSource = async () => ({ text: raw, from: "memo" });

    const bySlug = await readSkill(syntheticCatalog, syntheticSource, "skills.test.nested", { sections: ["label"] });
    const byHeading = await readSkill(syntheticCatalog, syntheticSource, "skills.test.nested", {
      sections: ["[**[Label](inner)**](outer)"]
    });
    expect(bySlug.ok).toBe(true);
    expect(byHeading.ok).toBe(true);
    if (bySlug.ok && byHeading.ok) {
      expect(bySlug.data.sections?.[0]?.content).toContain("Body line.");
      expect(byHeading.data.sections?.[0]?.content).toContain("Body line.");
    }
  });
});
