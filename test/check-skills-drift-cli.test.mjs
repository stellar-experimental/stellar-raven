import { execFile } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const REPO = resolve(import.meta.dirname, "..");
const definition = { id: "picked", owner: "o", repo: "r", path: "skills", ref: "release", mode: "pick", picks: ["one"] };
const source = {
  ...definition,
  type: "github",
  commit: "a".repeat(40),
  commit_date: "2026-01-15T00:00:00Z",
  skills: [{ name: "one" }]
};
const NEWER_SHA = "b".repeat(40);
const changed = (...filenames) => ({ behind_by: 0, files: filenames.map((filename) => ({ filename })) });

async function check({
  mode = "pick",
  path = "skills",
  exclusions = {},
  malformed = false,
  latestSha = source.commit,
  // Earlier than the pin's commit_date: a commit authored before the pin and merged after it.
  latestDate = "2026-01-11T00:00:00Z",
  comparison = changed()
} = {}) {
  const root = mkdtempSync(join(tmpdir(), "skills-drift-"));
  try {
    mkdirSync(join(root, "scripts", "lib"), { recursive: true });
    mkdirSync(join(root, "ecosystem-skills"));
    symlinkSync(join(REPO, "node_modules"), join(root, "node_modules"), "dir");
    copyFileSync(join(REPO, "scripts", "check-skills-drift.mjs"), join(root, "scripts", "check-skills-drift.mjs"));
    for (const name of ["shared", "skill-source-definitions"]) {
      copyFileSync(join(REPO, "scripts", "lib", `${name}.mjs`), join(root, "scripts", "lib", `${name}.mjs`));
    }
    writeFileSync(join(root, "ecosystem-skills", "MANIFEST.json"), JSON.stringify({ sources: [{ ...source, path }] }));
    writeFileSync(join(root, "ecosystem-skills", "sources.json"), JSON.stringify([{ ...definition, mode, path, picks: mode === "all" ? [] : ["one"] }]));
    writeFileSync(join(root, "ecosystem-skills", "groups.json"), JSON.stringify({ unpinnedUpstream: exclusions }));
    const mock = join(root, "mock.mjs");
    writeFileSync(mock, `
      globalThis.fetch = async (url) => {
        const parsed = new URL(url);
        let body;
        if (parsed.pathname.endsWith('/commits')) {
          body = [{ sha: '${latestSha}', commit: { committer: { date: '${latestDate}' } } }];
        } else if (parsed.pathname.includes('/compare/')) {
          if (!parsed.pathname.endsWith('/compare/${source.commit}...release')) throw new Error('compare ignored pin or ref');
          body = ${JSON.stringify(comparison)};
        } else if (parsed.pathname.includes('/contents')) {
          if (parsed.searchParams.get('ref') !== 'release') throw new Error('contents ignored source ref');
          body = ${malformed ? "{}" : JSON.stringify([{ type: "dir", name: "one" }, { type: "dir", name: "new-sibling" }, { type: "file", name: "README.md" }])};
        } else throw new Error('unexpected URL ' + url);
        return new Response(JSON.stringify(body));
      };
    `);
    return await new Promise((resolveRun) => {
      execFile(
        process.execPath,
        ["--import", mock, join(root, "scripts", "check-skills-drift.mjs"), "--json"],
        { encoding: "utf8" },
        (error, stdout, stderr) => {
          const status = error && typeof error.code === "number" ? error.code : error ? null : 0;
          resolveRun({ status, stdout, stderr });
        }
      );
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe("skills drift real CLI", () => {
  it.concurrent.each([{}, { picked: {} }])("reports a new sibling at the same commit with no exclusions: %j", async (exclusions) => {
    const result = await check({ exclusions });
    expect(result.status, result.stderr).toBe(1);
    expect(JSON.parse(result.stdout).results.find((entry) => entry.id === "picked")).toMatchObject({
      status: "DRIFT", note: expect.stringContaining("new-sibling")
    });
    expect(result.stdout).toContain("ecosystem-skills/sources.json");
    expect(result.stdout).not.toContain("pin them in ecosystem-skills/update.sh");
    expect(result.stderr).toContain("Source remediation:");
  });

  it.concurrent("accepts a recorded exclusion without inferring the mode from it", async () => {
    const result = await check({ exclusions: { picked: { "new-sibling": "out of scope" } } });
    expect(result.status, result.stderr).toBe(0);
  });

  it.concurrent.each([["all", "skills"], ["root", ""]])("does not enumerate %s sources even with exclusions", async (mode, path) => {
    const result = await check({ mode, path, malformed: true, exclusions: { picked: { ignored: "reason" } } });
    expect(result.status, result.stderr).toBe(0);
  });

  it.concurrent("supports cherry-picked skill directories at the repository root", async () => {
    const result = await check({ path: "." });
    expect(result.status, result.stderr).toBe(1);
    expect(result.stdout).toContain("new-sibling");
  });

  it.concurrent("reports an invalid directory response as a check error", async () => {
    const result = await check({ malformed: true });
    expect(result.status).toBe(2);
    expect(result.stdout).toContain("contents response has no directory array");
  });

  const driftNote = async (options) => {
    const result = await check({ mode: "all", latestSha: NEWER_SHA, ...options });
    expect(result.status, result.stderr).toBe(1);
    return JSON.parse(result.stdout).results.find((entry) => entry.id === "picked").note;
  };

  it.concurrent.each([
    ["skills", "skills/one/reference.md"],
    [".", "one/reference.md"]
  ])("names a mirrored skill changed by a commit dated before the pin (path %s)", async (path, filename) => {
    expect(await driftNote({ path, comparison: changed("site/data.ts", filename) })).toContain("mirrored skills touched: one");
  });

  it.concurrent("names a mirrored skill that lost a file to a rename", async () => {
    const comparison = { behind_by: 0, files: [{ filename: "archive/reference.md", previous_filename: "skills/one/reference.md" }] };
    expect(await driftNote({ comparison })).toContain("mirrored skills touched: one");
  });

  it.concurrent("does not name a skill for changes in a sibling dir that shares its prefix", async () => {
    const note = await driftNote({ comparison: changed("skills/one-more/SKILL.md", "skills/README.md") });
    expect(note).toContain("no mirrored skill dir differs from the pin");
    expect(note).not.toContain("touched");
  });

  it.concurrent.each([
    ["the pin is not an ancestor of the ref", { behind_by: 1, files: [] }],
    ["GitHub caps the file list", changed(...Array.from({ length: 300 }, (_, index) => `docs/${index}.md`))]
  ])("asks for a full review when %s", async (_label, comparison) => {
    const note = await driftNote({ comparison });
    expect(note).toContain("review every mirrored skill");
    expect(note).not.toContain("no mirrored skill dir differs");
  });

  it.concurrent("keeps the drift verdict when the comparison is unusable", async () => {
    expect(await driftNote({ comparison: {} })).toContain("annotation unavailable");
  });

  it.concurrent("reports commit drift on a mode:all source with source remediation", async () => {
    const result = await check({ mode: "all", latestSha: NEWER_SHA });
    expect(result.status, result.stderr).toBe(1);
    expect(JSON.parse(result.stdout).results.find((entry) => entry.id === "picked")).toMatchObject({
      status: "DRIFT",
      pinned: "a".repeat(12),
      upstream: "b".repeat(12)
    });
    expect(result.stderr).toContain("Source remediation:");
    expect(result.stderr).toContain("ecosystem-skills/update.sh");
  });
});
