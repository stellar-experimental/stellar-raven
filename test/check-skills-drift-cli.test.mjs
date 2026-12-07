import { execFile } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const REPO = resolve(import.meta.dirname, "..");
const definition = { id: "picked", owner: "o", repo: "r", path: "skills", ref: "release", mode: "pick", picks: ["one"] };
const source = { ...definition, type: "github", commit: "a".repeat(40), skills: [{ name: "one" }] };

async function check({ mode = "pick", path = "skills", exclusions = {}, malformed = false, latestSha = source.commit } = {}) {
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
        if (parsed.pathname.endsWith('/commits')) body = [{ sha: '${latestSha}' }];
        else if (parsed.pathname.includes('/contents')) {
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

  it.concurrent("reports commit drift on a mode:all source with source remediation", async () => {
    const result = await check({ mode: "all", latestSha: "b".repeat(40) });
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
