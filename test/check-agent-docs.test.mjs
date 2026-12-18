import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkDocLinksAndScripts, checkSkillHygiene, parseFrontmatter } from "../scripts/check-agent-docs.mjs";

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** A temp repo from `{ relPath: content }`; `link: false` skips the .claude/skills symlink. */
function tree(files, { link = true, linkTarget = "../.agents/skills" } = {}) {
  const root = mkdtempSync(join(tmpdir(), "agent-docs-"));
  roots.push(root);
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  if (link) {
    mkdirSync(join(root, ".claude"), { recursive: true });
    symlinkSync(linkTarget, join(root, ".claude/skills"));
  }
  return root;
}

const skill = (name, body = "Do the task.\n", description = "Use when a fixture needs a skill.") =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\n${body}`;
const rules = (findings) => findings.map((item) => item.rule);

describe("checkSkillHygiene", () => {
  it("passes a setup with no skills, or no skills folder", () => {
    expect(checkSkillHygiene(tree({}, { link: false }))).toEqual([]);
    const empty = tree({ ".agents/skills/.keep": "" }, { link: false });
    expect(checkSkillHygiene(empty)).toEqual([]);
  });

  it("passes a clean skill", () => {
    expect(checkSkillHygiene(tree({ ".agents/skills/demo/SKILL.md": skill("demo") }))).toEqual([]);
  });

  it("requires .claude/skills to be a symlink to ../.agents/skills", () => {
    const files = { ".agents/skills/demo/SKILL.md": skill("demo") };
    expect(rules(checkSkillHygiene(tree(files, { link: false })))).toEqual(["skills-link"]);
    expect(checkSkillHygiene(tree(files, { linkTarget: "../elsewhere" }))[0].message).toMatch(/points to '..\/elsewhere'/);
  });

  it("checks name, description, and a missing SKILL.md", () => {
    const root = tree({
      ".agents/skills/demo/SKILL.md": skill("other"),
      ".agents/skills/blank/SKILL.md": "---\nname: blank\ndescription:\n---\n",
      ".agents/skills/long/SKILL.md": skill("long", "", "x".repeat(1025)),
      ".agents/skills/bare/SKILL.md": "# no frontmatter\n",
      ".agents/skills/empty/notes.md": "notes\n"
    });
    const messages = checkSkillHygiene(root).map((item) => `${item.file}: ${item.message}`);
    expect(messages).toEqual(expect.arrayContaining([
      expect.stringMatching(/demo\/SKILL\.md: name 'other' must equal the directory name 'demo'/),
      expect.stringMatching(/blank\/SKILL\.md: description must be non-empty/),
      expect.stringMatching(/long\/SKILL\.md: description is 1025 characters/),
      expect.stringMatching(/bare\/SKILL\.md: missing YAML frontmatter/),
      expect.stringMatching(/empty\/SKILL\.md: skill directory has no SKILL\.md/)
    ]));
    expect(messages).toHaveLength(5);
  });

  it("reads folded and quoted descriptions", () => {
    expect(parseFrontmatter("---\nname: a\ndescription: >-\n  first line\n  second line\n---\n")).toEqual({
      name: "a",
      description: "first line second line"
    });
    expect(parseFrontmatter('---\nname: "a"\ndescription: \'quoted\'\n---\n')).toEqual({ name: "a", description: "quoted" });
    const root = tree({ ".agents/skills/demo/SKILL.md": `---\nname: demo\ndescription: >\n  ${"y".repeat(1100)}\n---\n` });
    expect(checkSkillHygiene(root)[0].message).toMatch(/1100 characters/);
  });

  it("rejects unquoted YAML colons in frontmatter values while accepting quoted ones", () => {
    const broken = tree({
      ".agents/skills/demo/SKILL.md": "---\nname: demo\ndescription: Investigate logs: MCP and traces.\n---\n"
    });
    expect(checkSkillHygiene(broken)).toEqual([
      expect.objectContaining({
        file: ".agents/skills/demo/SKILL.md",
        line: 3,
        rule: "skill-frontmatter",
        message: expect.stringContaining("unquoted YAML colon")
      })
    ]);

    const quoted = tree({
      ".agents/skills/demo/SKILL.md": '---\nname: demo\ndescription: "Investigate logs: MCP and traces."\n---\n'
    });
    expect(checkSkillHygiene(quoted)).toEqual([]);
  });

  it.each([
    ["finding-id", "See sd-077 for the bug."],
    ["finding-id", "Track wai-001 and cs-123."],
    ["case-id", "Re-run q-scf-grants first."],
    ["pr-ref", "Fixed in #604."],
    ["pr-ref", "(see #1234)"],
    ["line-ref", "The guard lives at src/server.ts:81."],
    ["line-ref", "Read eval/qa/lint-corpus.mjs:434 first."],
    ["iso-date", "As of 2026-11-17 the probe passes."]
  ])("rejects dated state (%s): %s", (rule, text) => {
    const root = tree({ ".agents/skills/demo/SKILL.md": skill("demo", `${text}\n`) });
    const findings = checkSkillHygiene(root);
    expect(rules(findings)).toContain(rule);
    expect(findings.find((item) => item.rule === rule).line).toBe(8);
  });

  it("scans every Markdown file under the skill, not only SKILL.md", () => {
    const root = tree({
      ".agents/skills/demo/SKILL.md": skill("demo"),
      ".agents/skills/demo/references/notes.md": "Round of 2026-07-11.\n"
    });
    expect(checkSkillHygiene(root)).toEqual([
      expect.objectContaining({ file: ".agents/skills/demo/references/notes.md", line: 1, rule: "iso-date" })
    ]);
  });

  it("allows dates in research/ links and protocol or schema version examples", () => {
    const body = [
      "Evidence: [`research/audits/2026-07-11-round.md`](../../../research/audits/2026-07-11-round.md).",
      'Send `{"protocolVersion":"2025-03-26"}` in initialize.',
      '"$schema": "https://example.test/2020-12-01/schema"',
      "Step 3 of section #2 and the A-123 label are fine; so is a SHA abc1234.",
      "The FAQ-style question and req-body are not case IDs."
    ].join("\n");
    expect(checkSkillHygiene(tree({ ".agents/skills/demo/SKILL.md": skill("demo", `${body}\n`) }))).toEqual([]);
  });

  it("still rejects a dated note beside a research/ link on the same line", () => {
    const body = "Per [the audit](../../../research/audits/2026-07-11-x.md), fixed 2026-08-01.";
    const findings = checkSkillHygiene(tree({ ".agents/skills/demo/SKILL.md": skill("demo", `${body}\n`) }));
    expect(findings.map((item) => item.message)).toEqual([expect.stringContaining("'2026-08-01'")]);
  });
});

describe("checkDocLinksAndScripts", () => {
  const pkg = JSON.stringify({ scripts: { test: "vitest", "eval:qa:lint": "node x", build: "x" } });

  it("resolves relative links to files and directories, with anchors and titles", () => {
    const root = tree({
      "package.json": pkg,
      "docs/guide.md": "# Guide\n",
      "src/index.ts": "",
      "AGENTS.md": [
        "[guide](docs/guide.md#guide) [dir](src/) [title](docs/guide.md \"Guide\") [angle](<docs/guide.md>)",
        "[web](https://example.test) [mail](mailto:a@b.test) [anchor](#top) ![img](docs/guide.md)",
        "[ignored](tmp/out.md) [results](eval/qa/results/run.json) [root](/docs/guide.md)",
        "[ref]: docs/guide.md"
      ].join("\n")
    }, { link: false });
    expect(checkDocLinksAndScripts(root)).toEqual([]);
  });

  it("reports broken links relative to the linking file, with its line", () => {
    const root = tree({
      "package.json": pkg,
      "docs/guide.md": "Intro\n\n[up](../MISSING.md) [ok](../AGENTS.md)\n",
      "AGENTS.md": "[gone](docs/nope.md)\n\n[ref]: research/missing.md\n"
    }, { link: false });
    expect(checkDocLinksAndScripts(root)).toEqual([
      expect.objectContaining({ file: "AGENTS.md", line: 1, rule: "broken-link", message: expect.stringContaining("docs/nope.md") }),
      expect.objectContaining({ file: "AGENTS.md", line: 3, rule: "broken-link", message: expect.stringContaining("research/missing.md") }),
      expect.objectContaining({ file: "docs/guide.md", line: 3, rule: "broken-link", message: expect.stringContaining("../MISSING.md") })
    ]);
  });

  it("ignores links inside code spans and fenced blocks", () => {
    const root = tree({
      "package.json": pkg,
      "README.md": "`[x](missing.md)`\n\n```md\n[y](missing.md)\n```\n"
    }, { link: false });
    expect(checkDocLinksAndScripts(root)).toEqual([]);
  });

  it("checks npm run names in code spans and fenced blocks against package.json", () => {
    const root = tree({
      "package.json": pkg,
      "README.md": [
        "Run `npm run eval:qa:lint -- --stale` and `npm test`, then `npm run build`.",
        "Run `npm run gone:script`.",
        "```sh",
        "npm run build && npm run missing",
        "```",
        "Prose that says npm run anything is not a command reference."
      ].join("\n")
    }, { link: false });
    expect(checkDocLinksAndScripts(root).map((item) => `${item.line}: ${item.message}`)).toEqual([
      "4: 'npm run missing' is not a package.json script",
      "2: 'npm run gone:script' is not a package.json script"
    ]);
  });

  it("rejects private machine paths", () => {
    const root = tree({
      "package.json": pkg,
      "CONTRIBUTING.md": "ok\nsee /Users/someone/repo\n/home/tyler/x and ~/backups/y\n"
    }, { link: false });
    expect(checkDocLinksAndScripts(root).map((item) => `${item.line}:${item.rule}`)).toEqual([
      "2:private-path",
      "3:private-path",
      "3:private-path"
    ]);
  });

  it("checks links, fragments, scripts, and /Users paths in TODO while exempting ~/backups/", () => {
    const root = tree({
      "package.json": pkg,
      ".agents/TODO.md": [
        "~/backups/archive.bundle and `npm run build`",
        "bad /Users/someone/secret and `npm run unknown`",
        "[ok](../AGENTS.md#spend-evals-and-case-text-privacy)",
        "[missing](rounds/gone.md)",
        "[stale](../AGENTS.md#old)"
      ].join("\n"),
      "AGENTS.md": "## Spend, evals, and case-text privacy\n"
    });
    expect(checkDocLinksAndScripts(root)).toEqual([
      expect.objectContaining({ file: ".agents/TODO.md", line: 4, rule: "broken-link" }),
      expect.objectContaining({ file: ".agents/TODO.md", line: 5, rule: "broken-link", message: expect.stringContaining("#old") }),
      expect.objectContaining({ file: ".agents/TODO.md", line: 2, rule: "npm-script" }),
      expect.objectContaining({ file: ".agents/TODO.md", line: 2, rule: "private-path" })
    ]);
  });

  it("does not let inline triple-backtick code swallow later broken links and accepts HTML/line anchors", () => {
    const root = tree({
      "package.json": pkg,
      "README.md": [
        "```npm test``` runs tests.",
        '<a id="custom-anchor"></a>',
        "[ok](#custom-anchor) [line](README.md#L1) [broken](missing.md)"
      ].join("\n")
    }, { link: false });
    expect(checkDocLinksAndScripts(root)).toEqual([
      expect.objectContaining({ line: 3, rule: "broken-link", message: expect.stringContaining("missing.md") })
    ]);
  });

  it("skips fragment reads for symlinked Markdown files outside the repository root", () => {
    const outside = mkdtempSync(join(tmpdir(), "check-agent-docs-out-"));
    roots.push(outside);
    writeFileSync(join(outside, "ext.md"), "# Other Heading\n");
    const root = tree({
      "package.json": pkg,
      "README.md": "[ext](ext-link.md#nonexistent)\n"
    }, { link: false });
    symlinkSync(join(outside, "ext.md"), join(root, "ext-link.md"));
    expect(checkDocLinksAndScripts(root)).toEqual([]);
  });

  it("matches rendered headings, encoded fragments and duplicate suffixes across files", () => {
    const root = tree({
      "package.json": pkg,
      "notes/other guide.md": [
        "## [Café](url) & `run_it`! ##",
        "## Repeat",
        "## Repeat-1",
        "## Repeat",
        "~~~md",
        "## Example",
        "~~~"
      ].join("\n"),
      "docs/deep/ref.md": [
        "[ok](../../notes/other%20guide.md?view=1#caf%C3%A9--run_it)",
        "[repeat]: <../../notes/other guide.md#repeat-2>",
        "[code](../../notes/other%20guide.md#example)",
        "[missing]: ../../notes/other%20guide.md#repeat-3"
      ].join("\n")
    });
    expect(checkDocLinksAndScripts(root)).toEqual([
      expect.objectContaining({ line: 3, message: expect.stringContaining("#example") }),
      expect.objectContaining({ line: 4, message: expect.stringContaining("#repeat-3") })
    ]);
  });

  it("uses visible heading text and ignores indented fenced examples", () => {
    const root = tree({
      "package.json": pkg,
      "README.md": [
        "## _Quick_ start",
        "## Tools &amp; setup",
        "## `_private_`",
        "  ```md",
        "  [example](#only-in-code)",
        "  ## Only in code",
        "  ```",
        "[start](#quick-start) [tools](#tools--setup) [code](#_private_)",
        "[missing](#only-in-code)"
      ].join("\n")
    });
    expect(checkDocLinksAndScripts(root)).toEqual([
      expect.objectContaining({ line: 9, rule: "broken-link", message: expect.stringContaining("#only-in-code") })
    ]);
  });

  it("checks same-page headings and skips external, ignored and non-Markdown fragments", () => {
    const root = tree({
      "package.json": pkg,
      "README.md": [
        "Quick start",
        "===========",
        "[here](#quick-start) [source](package.json#L1) [remote](https://example.test/#there)",
        "[ignored](tmp/output.md#later) [missing](#gone)"
      ].join("\n")
    });
    expect(checkDocLinksAndScripts(root)).toEqual([
      expect.objectContaining({ line: 4, rule: "broken-link", message: expect.stringContaining("#gone") })
    ]);
  });

  it("covers nested docs and skill Markdown by default, and skips absent files", () => {
    const root = tree({
      "package.json": pkg,
      "docs/ops.md": "[x](missing.md)\n",
      "docs/nested/deep.md": "[x](missing.md)\n",
      ".agents/skills/demo/references/r.md": "`npm run nope`\n",
      "notes/other.md": "[x](missing.md)\n"
    }, { link: false });
    expect(checkDocLinksAndScripts(root).map((item) => item.file).sort()).toEqual([
      ".agents/skills/demo/references/r.md",
      "docs/nested/deep.md",
      "docs/ops.md"
    ]);
  });

  it("checks an explicit file list", () => {
    const root = tree({ "package.json": pkg, "notes/other.md": "[x](missing.md)\n" }, { link: false });
    expect(rules(checkDocLinksAndScripts(root, ["notes/other.md", "absent.md"]))).toEqual(["broken-link"]);
  });
});
