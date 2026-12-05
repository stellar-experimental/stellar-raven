/**
 * Tests for scripts/find-uncited-golden-round-json.mjs:
 * - Repository invariant: zero uncited JSON files remain in the two golden-round folders.
 * - Synthetic corpus & CLI behavior: full-path, relative-path, sentence-period, register, hidden-file,
 *   and directory-level citations are kept; partial-name lookalikes do not false-match; missing
 *   scopes and rg errors fail closed without leaking stderr or file content; candidate files are
 *   never read; stdout/stderr never print file content or case filenames.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { IGNORE_FILES } from "../scripts/agent-hooks/case-search-guard.mjs";
import {
  DEFAULT_PATHS_SEARCH_SCOPES,
  DEFAULT_SEARCH_SCOPES,
  ancestorRoundDirs,
  ancestorRoundDirsForPath,
  citationPattern,
  directoryCitationPattern,
  listRoundJsonFiles,
  loadCandidatePathsFile,
  scanGoldenRoundJson,
  scanRoundPaths,
  siblingCitationPattern,
  validateRoundCandidatePath,
} from "../scripts/find-uncited-golden-round-json.mjs";

const REPO = join(import.meta.dirname, "..");
const SCRIPT = join(REPO, "scripts/find-uncited-golden-round-json.mjs");

const rgProbe = spawnSync("rg", ["--version"], { encoding: "utf8" });
const hasRg = rgProbe.status === 0;
if (!hasRg && !process.env.CI) {
  console.warn("find-uncited-golden-round-json tests skipped: ripgrep (rg) is not on PATH; CI installs it and fails without it");
}

describe("citationPattern and directoryCitationPattern", () => {
  const fileRe = (rel) => new RegExp(citationPattern(rel));
  const dirRe = (dir) => new RegExp(directoryCitationPattern(dir));

  it("matches full paths, relative citations, hash fragments, and sentence-ending periods", () => {
    expect(fileRe("map/taxonomy.json").test("(map/taxonomy.json, wallets.unsolicited-assets)")).toBe(true);
    expect(fileRe("audit/audit-assets.json").test(".agents/rounds/2026-11-14-golden-coverage-audit/audit/audit-assets.json#q-x")).toBe(true);
    expect(fileRe("pass1/soroban-04.json").test("See .agents/rounds/2026-11-02-golden-audit/pass1/soroban-04.json.")).toBe(true);
    expect(fileRe("pass1/soroban-04.json").test('".agents/rounds/2026-11-02-golden-audit/pass1/soroban-04.json."')).toBe(true);
    expect(fileRe("rejudge-set.json").test("rejudge-set.json")).toBe(true);
  });

  it("rejects partial-name and extension-suffix lookalikes", () => {
    expect(fileRe("gap/gap-1.json").test("gap/gap-1.slots.json")).toBe(false);
    expect(fileRe("gap/gap-1.json").test("other-gap/gap-1.json")).toBe(false);
    expect(fileRe("gap/gap-1.json").test("foo_gap/gap-1.json")).toBe(false);
    expect(fileRe("gap/gap-1.json").test("v2.gap/gap-1.json")).toBe(false);
    expect(fileRe("gap/gap-1.json").test("gap/gap-1.json.bak")).toBe(false);
    expect(fileRe("gap/gap-1.json").test("gap/gap-1.jsonl")).toBe(false);
    expect(fileRe("map/taxonomy.json").test("eval/qa/taxonomy.json")).toBe(false);
  });

  it("matches directory citations without matching specific files inside the directory", () => {
    const gapDir = dirRe("2026-11-14-golden-coverage-audit/gap");
    expect(gapDir.test('".agents/rounds/2026-11-14-golden-coverage-audit/gap/"')).toBe(true);
    expect(gapDir.test("See 2026-11-14-golden-coverage-audit/gap/.")).toBe(true);
    expect(gapDir.test("2026-11-14-golden-coverage-audit/gap/*.json")).toBe(true);
    expect(gapDir.test(".agents/rounds/2026-11-14-golden-coverage-audit/gap/gap-1.json")).toBe(false);
    expect(gapDir.test(".agents/rounds/2026-11-14-golden-coverage-audit/gap/.hidden")).toBe(false);
    expect(gapDir.test("x2026-11-14-golden-coverage-audit/gap/")).toBe(false);
  });

  it("computes ancestor round directories from root to parent", () => {
    expect(
      ancestorRoundDirs({
        roundDir: ".agents/rounds/2026-11-14-golden-coverage-audit",
        roundRelative: "gap/nested/gap-2.json",
      }),
    ).toEqual([
      "2026-11-14-golden-coverage-audit",
      "2026-11-14-golden-coverage-audit/gap",
      "2026-11-14-golden-coverage-audit/gap/nested",
    ]);
  });
});

describe("golden-round JSON citation invariant on the repository", () => {
  it.skipIf(!hasRg && !process.env.CI)("has zero uncited JSON files remaining in the two golden rounds", () => {
    expect(hasRg, "ripgrep must be installed in CI").toBe(true);
    const report = scanGoldenRoundJson({ repoDir: REPO });
    expect(report.summary.cited).toBeGreaterThan(0);
    expect(report.uncited.map((entry) => entry.path)).toEqual([]);
  }, 30_000);
});

describe("find-uncited-golden-round-json on a synthetic repository", () => {
  const CASE_CANARY = "SYNTHETIC_CASE_TEXT_CANARY_9b2e";
  const ROUND_CANARY = "SYNTHETIC_ROUND_BODY_CANARY_4c1d";
  let root;

  const write = (relPath, content) => {
    mkdirSync(dirname(join(root, relPath)), { recursive: true });
    writeFileSync(join(root, relPath), content);
  };

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "golden-round-flush-"));

    // Copy real `.ignore` files so ripgrep sees the exact ignore layout used by the repository.
    for (const ignoreFile of IGNORE_FILES) {
      write(ignoreFile, readFileSync(join(REPO, ignoreFile)));
    }

    // Create every default search scope so fail-closed scope validation passes.
    for (const scope of DEFAULT_SEARCH_SCOPES) {
      if (scope.endsWith(".json")) {
        write(scope, "{}\n");
      } else {
        mkdirSync(join(root, scope), { recursive: true });
      }
    }

    // Candidate golden-round JSON files (deliberately non-JSON bytes with a canary prove the
    // script never opens or parses candidate files).
    write(".agents/rounds/2026-11-02-golden-audit/pass1/cited-period.json", `NOT JSON ${ROUND_CANARY}`);
    write(".agents/rounds/2026-11-02-golden-audit/pass1/cited-hidden.json", `NOT JSON ${ROUND_CANARY}`);
    write(".agents/rounds/2026-11-02-golden-audit/pass1/uncited-one.json", `NOT JSON ${ROUND_CANARY}`);
    write(".agents/rounds/2026-11-14-golden-coverage-audit/audit/audit-a.json", `NOT JSON ${ROUND_CANARY}`);
    write(".agents/rounds/2026-11-14-golden-coverage-audit/gap/gap-1.json", `NOT JSON ${ROUND_CANARY}`);
    write(".agents/rounds/2026-11-14-golden-coverage-audit/gap/gap-1.slots.json", `NOT JSON ${ROUND_CANARY}`);
    write(".agents/rounds/2026-11-14-golden-coverage-audit/gap/gap-2.json", `NOT JSON ${ROUND_CANARY}`);
    write(".agents/rounds/2026-11-14-golden-coverage-audit/map/taxonomy.json", `NOT JSON ${ROUND_CANARY}`);
    write(".agents/rounds/2026-11-14-golden-coverage-audit/resweep/resweep-1.json", `NOT JSON ${ROUND_CANARY}`);
    write(".agents/rounds/2026-11-14-golden-coverage-audit/verify/uncited-two.json", `NOT JSON ${ROUND_CANARY}`);
    // Non-JSON file in a round folder should be ignored.
    write(".agents/rounds/2026-11-14-golden-coverage-audit/notes.md", "markdown stays");
    // Symlink in a round folder should be skipped.
    symlinkSync("notes.md", join(root, ".agents/rounds/2026-11-14-golden-coverage-audit/link.json"));

    // Citations in ignored case folders (direct file, period-terminated, and directory-level).
    write(
      "eval/qa/corpus/battery/a/q-secret-case.json",
      JSON.stringify({
        id: "q-secret-case",
        golden: CASE_CANARY,
        provenance: [
          ".agents/rounds/2026-11-14-golden-coverage-audit/audit/audit-a.json#q-secret-case",
          "Verified in .agents/rounds/2026-11-02-golden-audit/pass1/cited-period.json.",
          ".agents/rounds/2026-11-14-golden-coverage-audit/gap/",
        ],
        lookalikes: ["other-gap/gap-1.json", "gap/gap-1.json.bak", "eval/qa/taxonomy.json"],
      }),
    );
    // Dotfile inside a search scope should be searched when --hidden is enabled.
    write("eval/qa/corpus/.hidden-provenance.txt", "pass1/cited-hidden.json\n");
    write(
      "eval/qa/consistency-register.json",
      JSON.stringify({ source: ".agents/rounds/2026-11-14-golden-coverage-audit/resweep/resweep-1.json" }),
    );
    write("improvements/docs/sd-999.md", "Relative references: (map/taxonomy.json) and (gap/gap-1.json).\n");
    spawnSync("git", ["init", "-q"], { cwd: root });
  });

  afterAll(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it("lists candidate JSON files without following symlinks or picking up non-JSON", () => {
    const listed = listRoundJsonFiles(root).map((entry) => entry.path);
    expect(listed).toEqual([
      ".agents/rounds/2026-11-02-golden-audit/pass1/cited-hidden.json",
      ".agents/rounds/2026-11-02-golden-audit/pass1/cited-period.json",
      ".agents/rounds/2026-11-02-golden-audit/pass1/uncited-one.json",
      ".agents/rounds/2026-11-14-golden-coverage-audit/audit/audit-a.json",
      ".agents/rounds/2026-11-14-golden-coverage-audit/gap/gap-1.json",
      ".agents/rounds/2026-11-14-golden-coverage-audit/gap/gap-1.slots.json",
      ".agents/rounds/2026-11-14-golden-coverage-audit/gap/gap-2.json",
      ".agents/rounds/2026-11-14-golden-coverage-audit/map/taxonomy.json",
      ".agents/rounds/2026-11-14-golden-coverage-audit/resweep/resweep-1.json",
      ".agents/rounds/2026-11-14-golden-coverage-audit/verify/uncited-two.json",
    ]);
  });

  it.skipIf(!hasRg && !process.env.CI)(
    "classifies direct, hidden, and directory-cited files separately from uncited files without false-matching lookalikes",
    () => {
      expect(hasRg, "ripgrep must be installed in CI").toBe(true);
      const report = scanGoldenRoundJson({ repoDir: root });
      expect(report.summary).toEqual({
        total: 10,
        cited: 8,
        citedDirect: 6,
        citedDirectoryOnly: 2,
        uncited: 2,
      });
      expect(report.uncited.map((entry) => entry.path)).toEqual([
        ".agents/rounds/2026-11-02-golden-audit/pass1/uncited-one.json",
        ".agents/rounds/2026-11-14-golden-coverage-audit/verify/uncited-two.json",
      ]);

      const gap1 = report.cited.find((entry) => entry.roundRelative === "gap/gap-1.json");
      expect(gap1.byScope).toEqual({ improvements: { files: 1, matches: 1 } });
      expect(gap1.dirCitations).toEqual([
        {
          dir: "2026-11-14-golden-coverage-audit/gap/",
          totalFiles: 1,
          totalMatches: 1,
          byScope: { "eval/qa/corpus": { files: 1, matches: 1 } },
        },
      ]);

      const gap2 = report.cited.find((entry) => entry.roundRelative === "gap/gap-2.json");
      expect(gap2.totalFiles).toBe(0);
      expect(gap2.dirCitations).toHaveLength(1);
      expect(gap2.dirCitations[0].dir).toBe("2026-11-14-golden-coverage-audit/gap/");

      const auditA = report.cited.find((entry) => entry.roundRelative === "audit/audit-a.json");
      expect(auditA.byScope).toEqual({ "eval/qa/corpus": { files: 1, matches: 1 } });

      const resweep1 = report.cited.find((entry) => entry.roundRelative === "resweep/resweep-1.json");
      expect(resweep1.byScope).toEqual({ "eval/qa/consistency-register.json": { files: 1, matches: 1 } });
    },
  );

  it("fails closed when any configured search scope or round directory is missing", () => {
    expect(() => scanGoldenRoundJson({ repoDir: root, searchScopes: ["eval/qa/corpus", "does/not/exist"] })).toThrow(
      /missing search scopes: does\/not\/exist/,
    );
    expect(() => scanGoldenRoundJson({ repoDir: root, searchScopes: [] })).toThrow(/no search scopes/);
    expect(() => scanGoldenRoundJson({ repoDir: root, roundDirs: [".agents/rounds/missing-round"] })).toThrow(
      /missing golden round directories: \.agents\/rounds\/missing-round/,
    );
    const emptyDir = mkdtempSync(join(tmpdir(), "golden-round-empty-"));
    try {
      expect(() => scanGoldenRoundJson({ repoDir: emptyDir })).toThrow(/missing golden round directories/);
    } finally {
      rmSync(emptyDir, { recursive: true, force: true });
    }
  });

  // Fixed work whose wall time depends on suite load; the timeout only guards against a hang.
  it.skipIf(!hasRg && !process.env.CI)("never leaks file content or case filenames across all CLI output modes and honors --check", { timeout: 30_000 }, () => {
    expect(hasRg, "ripgrep must be installed in CI").toBe(true);
    const invocations = [
      { args: ["--repo", root], expectedStatus: 0 },
      { args: ["--repo", root, "--uncited"], expectedStatus: 0 },
      { args: ["--repo", root, "--cited"], expectedStatus: 0 },
      { args: ["--repo", root, "--json"], expectedStatus: 0 },
      { args: ["--repo", root, "--uncited", "--check"], expectedStatus: 1 },
    ];
    for (const { args, expectedStatus } of invocations) {
      const cli = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
      expect(cli.status, args.join(" ")).toBe(expectedStatus);
      const combined = `${cli.stdout}\n${cli.stderr}`;
      expect(combined.includes(CASE_CANARY), `case canary leaked for ${args.join(" ")}`).toBe(false);
      expect(combined.includes(ROUND_CANARY), `round canary leaked for ${args.join(" ")}`).toBe(false);
      expect(combined.includes("q-secret-case"), `case filename leaked for ${args.join(" ")}`).toBe(false);
    }

    const uncitedRun = spawnSync(process.execPath, [SCRIPT, "--repo", root, "--uncited"], { encoding: "utf8" });
    expect(uncitedRun.stdout.trim().split("\n")).toEqual([
      ".agents/rounds/2026-11-02-golden-audit/pass1/uncited-one.json",
      ".agents/rounds/2026-11-14-golden-coverage-audit/verify/uncited-two.json",
    ]);

    // Remove the uncited files in the synthetic repo and confirm `--check` passes.
    for (const rel of uncitedRun.stdout.trim().split("\n")) {
      rmSync(join(root, rel));
    }
    const cleanRun = spawnSync(process.execPath, [SCRIPT, "--repo", root, "--check"], { encoding: "utf8" });
    expect(cleanRun.status).toBe(0);
    expect(cleanRun.stdout).toContain("8 total, 8 cited (6 direct, 2 directory-only), 0 uncited");
  });

  it("handles --help regardless of flag order and rejects malformed CLI arguments", () => {
    for (const args of [["--help"], ["-h"], ["--help", "--json"], ["--json", "--help"]]) {
      const cli = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
      expect(cli.status, args.join(" ")).toBe(0);
      expect(cli.stdout).toMatch(/^Usage: node scripts\/find-uncited-golden-round-json\.mjs/);
    }
    for (const args of [["--repo"], ["--repo", "--check"], ["--uncited", "--json"], ["--bogus"]]) {
      const cli = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
      expect(cli.status, args.join(" ")).toBe(1);
      expect(cli.stderr).toMatch(/^find-uncited-golden-round-json failed:/);
    }
  });

  it("fails closed on missing rg or rg exit status 2 without leaking stderr content", () => {
    const missingRg = spawnSync(process.execPath, [SCRIPT, "--repo", root], {
      encoding: "utf8",
      env: { PATH: "" },
    });
    expect(missingRg.status).toBe(1);
    expect(missingRg.stderr).toMatch(/failed to run rg:/);

    const stubBin = mkdtempSync(join(tmpdir(), "rg-stub-"));
    const STDERR_CANARY = "SECRET_RG_STDERR_CASE_PATH_88e1";
    try {
      const stubRg = join(stubBin, "rg");
      writeFileSync(stubRg, `#!/bin/sh\necho "${STDERR_CANARY}" >&2\nexit 2\n`);
      chmodSync(stubRg, 0o755);
      const rgError = spawnSync(process.execPath, [SCRIPT, "--repo", root], {
        encoding: "utf8",
        env: { ...process.env, PATH: `${stubBin}:${process.env.PATH ?? ""}` },
      });
      expect(rgError.status).toBe(1);
      expect(rgError.stderr).toContain("rg exited with status 2 (1 stderr line(s) suppressed)");
      expect(rgError.stderr.includes(STDERR_CANARY)).toBe(false);
      expect(rgError.stdout.includes(STDERR_CANARY)).toBe(false);
    } finally {
      rmSync(stubBin, { recursive: true, force: true });
    }
  });
});

describe("generalized --paths-file validation and loading", () => {
  let root;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "round-paths-unit-"));
    mkdirSync(join(root, ".agents/rounds/2026-10-08-synthetic-round"), { recursive: true });
    writeFileSync(join(root, ".agents/rounds/2026-08-29-demo.md"), "ledger\n");
    writeFileSync(join(root, ".agents/rounds/2026-10-08-synthetic-round/report.md"), "report\n");
    symlinkSync("report.md", join(root, ".agents/rounds/2026-10-08-synthetic-round/link.md"));
    symlinkSync("missing-target.md", join(root, ".agents/rounds/2026-10-08-synthetic-round/dangling.md"));
    symlinkSync("2026-10-08-synthetic-round", join(root, ".agents/rounds/2026-10-08-symlink-dir"));
  });

  afterAll(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it("computes ancestor directories for nested paths and empty array for top-level files", () => {
    expect(ancestorRoundDirsForPath("2026-08-29-demo.md")).toEqual([]);
    expect(ancestorRoundDirsForPath("2026-10-28-synthetic-repair/foo.md")).toEqual(["2026-10-28-synthetic-repair"]);
    expect(ancestorRoundDirsForPath("2026-10-28-synthetic-repair/verify/final.md")).toEqual([
      "2026-10-28-synthetic-repair",
      "2026-10-28-synthetic-repair/verify",
    ]);
  });

  it("matches same-line sibling citations without matching path-prefixed unrelated files", () => {
    expect(siblingCitationPattern("2026-08-29-demo.md")).toBeNull();
    const sibRe = (token) => new RegExp(siblingCitationPattern(token));

    const review2 = sibRe("2026-10-13-synthetic-followup/review-rs2.md");
    expect(review2.test("Records: .agents/rounds/2026-10-13-synthetic-followup/review-rs1.md and review-rs2.md.")).toBe(true);
    expect(review2.test("See review-rs2.md alongside .agents/rounds/2026-10-13-synthetic-followup/review-rs1.md")).toBe(true);
    expect(review2.test("Records: .agents/rounds/2026-10-13-synthetic-followup/review-rs1.md and other/review-rs2.md")).toBe(false);
    expect(review2.test("Records: .agents/rounds/2026-10-13-synthetic-followup/review-rs1.md and xreview-rs2.md")).toBe(false);
    expect(review2.test("Records: .agents/rounds/2026-10-13-synthetic-followup/review-rs1.md and review-rs2.md.bak")).toBe(false);

    const helper = sibRe("2026-11-02-synthetic-migration/helper.mjs");
    expect(helper.test(".agents/rounds/2026-11-02-synthetic-migration/rank.json (script helper.mjs)")).toBe(true);
    expect(helper.test("Unrelated round 2026-11-03-other/rank.json (script helper.mjs)")).toBe(false);
  });

  it("validates round candidate paths and rejects traversal, whitespace, non-round paths, directories, and symlinks without echoing content", () => {
    expect(validateRoundCandidatePath(".agents/rounds/2026-08-29-demo.md", root)).toEqual({
      path: ".agents/rounds/2026-08-29-demo.md",
      matchToken: "2026-08-29-demo.md",
    });
    expect(validateRoundCandidatePath(".agents/rounds/2026-10-08-synthetic-round/report.md", root)).toEqual({
      path: ".agents/rounds/2026-10-08-synthetic-round/report.md",
      matchToken: "2026-10-08-synthetic-round/report.md",
    });

    const LINE_CANARY = "SYNTHETIC_LINE_CANARY_77f2";
    const traversalCases = [
      ".agents/rounds/../eval/qa/cases.json",
      ".agents/rounds/2026-10-08-synthetic-round/../../eval/holdout-cases.json",
      "../.agents/rounds/2026-08-29-demo.md",
    ];
    for (const bad of traversalCases) {
      expect(() => validateRoundCandidatePath(bad, root, "entry #1")).toThrow(/path traversal \("\.\."\) is not allowed/);
    }

    const nonRoundCases = [
      "eval/qa/cases.json",
      "/etc/passwd",
      ".agents/TODO.md",
      `not-a-path-${LINE_CANARY}`,
    ];
    for (const bad of nonRoundCases) {
      let caught = null;
      try {
        validateRoundCandidatePath(bad, root, "entry #1");
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(Error);
      expect(caught.message).toMatch(/must start with "\.agents\/rounds\/"/);
      expect(caught.message.includes(LINE_CANARY)).toBe(false);
    }

    // Embedded whitespace / free text and Unicode line separators must be rejected without echoing.
    for (const bad of [
      `.agents/rounds/2026-10-08-synthetic-round/report.md ${LINE_CANARY}`,
      `.agents/rounds/2026-10-08-synthetic-round/report.md\u2028${LINE_CANARY}`,
      ".agents/rounds/a\\b.md",
    ]) {
      let caught = null;
      try {
        validateRoundCandidatePath(bad, root, "entry #1");
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(Error);
      expect(caught.message).toMatch(/whitespace, backslashes, and control characters/);
      expect(caught.message.includes(LINE_CANARY)).toBe(false);
    }

    expect(() => validateRoundCandidatePath(".agents/rounds/", root)).toThrow(/must name a file/);
    expect(() => validateRoundCandidatePath(".agents/rounds/2026-10-08-synthetic-round/", root)).toThrow(/must name a file/);
    expect(() => validateRoundCandidatePath(".agents/rounds/2026-10-08-synthetic-round", root)).toThrow(/expected a file, not a directory/);
    expect(() => validateRoundCandidatePath(".agents/rounds/2026-10-08-synthetic-round/link.md", root)).toThrow(/symlinks are not allowed/);
    expect(() => validateRoundCandidatePath(".agents/rounds/2026-10-08-synthetic-round/dangling.md", root)).toThrow(/symlinks are not allowed/);
    expect(() => validateRoundCandidatePath(".agents/rounds/2026-10-08-symlink-dir/report.md", root)).toThrow(/symlinks are not allowed/);
    expect(() => validateRoundCandidatePath(".agents/rounds/a//b.md", root)).toThrow(/empty or "\." path segments/);
    expect(() => validateRoundCandidatePath(".agents/rounds/./b.md", root)).toThrow(/empty or "\." path segments/);
    expect(() => validateRoundCandidatePath(" .agents/rounds/a.md ", root)).toThrow(/empty or whitespace-padded/);
    expect(() => validateRoundCandidatePath(42, root)).toThrow(/expected a string/);
  });

  it("loads newline, JSON-array, and JSON-key paths files and fails closed without leaking content", () => {
    const txtFile = join(root, "paths.txt");
    writeFileSync(
      txtFile,
      "# comment line\n\n.agents/rounds/2026-08-29-demo.md\n  .agents/rounds/2026-10-08-synthetic-round/report.md  \n",
    );
    expect(loadCandidatePathsFile(txtFile)).toEqual([
      ".agents/rounds/2026-08-29-demo.md",
      ".agents/rounds/2026-10-08-synthetic-round/report.md",
    ]);

    const arrFile = join(root, "paths-array.json");
    writeFileSync(arrFile, JSON.stringify([".agents/rounds/2026-08-29-demo.md"]));
    expect(loadCandidatePathsFile(arrFile)).toEqual([".agents/rounds/2026-08-29-demo.md"]);

    const objFile = join(root, "paths-object.json");
    writeFileSync(
      objFile,
      JSON.stringify({ prune_tiers: { "A-closed-rounds": [".agents/rounds/2026-10-08-synthetic-round/report.md"] } }),
    );
    expect(loadCandidatePathsFile(objFile, { jsonKey: "prune_tiers.A-closed-rounds" })).toEqual([
      ".agents/rounds/2026-10-08-synthetic-round/report.md",
    ]);
    expect(() => loadCandidatePathsFile(objFile)).toThrow(/JSON array of strings/);
    expect(() => loadCandidatePathsFile(objFile, { jsonKey: "prune_tiers.missing" })).toThrow(/does not contain key/);
    expect(() => loadCandidatePathsFile(objFile, { jsonKey: "prune_tiers" })).toThrow(/is not an array/);

    const BAD_JSON_CANARY = "SYNTHETIC_BROKEN_JSON_BODY_991a";
    const brokenJson = join(root, "broken.json");
    writeFileSync(brokenJson, `{"payload": "${BAD_JSON_CANARY}`);
    let caught = null;
    try {
      loadCandidatePathsFile(brokenJson);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(caught.message).toBe("failed to parse JSON paths file");
    expect(caught.message.includes(BAD_JSON_CANARY)).toBe(false);

    const emptyFile = join(root, "empty.txt");
    writeFileSync(emptyFile, "# only comments\n\n");
    expect(() => loadCandidatePathsFile(emptyFile)).toThrow(/no candidate paths/);
  });
});

describe("generalized --paths-file mode on a synthetic repository", () => {
  const CASE_CANARY = "SYNTHETIC_PATHS_CASE_CANARY_3f8a";
  const ROUND_CANARY = "SYNTHETIC_PATHS_ROUND_CANARY_6d2c";
  let root;
  let pathsTxt;
  let pathsJsonArray;
  let pathsJsonObj;
  let pathsCitedOnly;
  let pathsTraversal;

  const write = (relPath, content) => {
    mkdirSync(dirname(join(root, relPath)), { recursive: true });
    writeFileSync(join(root, relPath), content);
  };

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "round-paths-scan-"));

    for (const ignoreFile of IGNORE_FILES) {
      write(ignoreFile, readFileSync(join(REPO, ignoreFile)));
    }

    for (const scope of DEFAULT_PATHS_SEARCH_SCOPES) {
      if (scope.endsWith(".json")) {
        write(scope, "{}\n");
      } else {
        mkdirSync(join(root, scope), { recursive: true });
      }
    }

    // Candidate files of multiple extensions, all carrying ROUND_CANARY to prove they are never read.
    const candidates = [
      ".agents/rounds/2026-08-28-synthetic-uncited.md",
      ".agents/rounds/2026-08-29-demo.md",
      ".agents/rounds/2026-10-01-synthetic-backlog/README.md",
      ".agents/rounds/2026-10-01-synthetic-backlog/REPORT.md",
      ".agents/rounds/2026-10-02-synthetic-routing/unused.mjs",
      ".agents/rounds/2026-10-08-synthetic-round/comparison-summary.json",
      ".agents/rounds/2026-10-08-synthetic-round/sub/notes.txt",
      ".agents/rounds/2026-10-09-synthetic-backlog/other.mjs",
      ".agents/rounds/2026-10-09-synthetic-backlog/routing-design/diff.patch",
      ".agents/rounds/2026-10-13-synthetic-followup/review-rs2.md",
      ".agents/rounds/2026-10-28-synthetic-repair/foo.md",
    ];
    for (const rel of candidates) {
      write(rel, `UNREAD_CANDIDATE ${ROUND_CANARY}\n`);
    }

    // Protected citations across eval/qa/corpus, eval/holdout-cases.json, eval/protocol-history-blind-cases-v2.json, and improvements/.
    write(
      "eval/qa/corpus/battery/b/q-secret-paths-case.json",
      JSON.stringify({
        id: "q-secret-paths-case",
        golden: CASE_CANARY,
        provenance: [
          "See .agents/rounds/2026-08-29-demo.md.",
          "Folder citation: .agents/rounds/2026-10-08-synthetic-round/",
          "Generic refs that must NOT false-match: README.md, other-round/REPORT.md, and .agents/rounds/ generally.",
        ],
      }),
    );
    write(
      "eval/holdout-cases.json",
      JSON.stringify({
        note: CASE_CANARY,
        ref: "2026-10-28-synthetic-repair/foo.md#summary",
      }),
    );
    write(
      "eval/protocol-history-blind-cases-v2.json",
      JSON.stringify({
        note: CASE_CANARY,
        dirRef: ".agents/rounds/2026-10-09-synthetic-backlog/routing-design/",
      }),
    );
    write(
      "improvements/resolved.json",
      JSON.stringify({
        note: "Records: .agents/rounds/2026-10-13-synthetic-followup/review-rs1.md and review-rs2.md.",
        also: "Also cites .agents/rounds/2026-08-29-demo.md.",
      }),
    );

    pathsTxt = join(root, "candidates.txt");
    writeFileSync(pathsTxt, `# Tier A synthetic candidates\n${candidates.join("\n")}\n`);

    pathsJsonArray = join(root, "candidates.json");
    writeFileSync(pathsJsonArray, JSON.stringify(candidates, null, 2));

    pathsJsonObj = join(root, "manifest.json");
    writeFileSync(pathsJsonObj, JSON.stringify({ prune_tiers: { "A-closed-rounds": candidates } }, null, 2));

    pathsCitedOnly = join(root, "cited-only.json");
    writeFileSync(
      pathsCitedOnly,
      JSON.stringify([
        ".agents/rounds/2026-08-29-demo.md",
        ".agents/rounds/2026-10-08-synthetic-round/sub/notes.txt",
        ".agents/rounds/2026-10-13-synthetic-followup/review-rs2.md",
        ".agents/rounds/2026-10-28-synthetic-repair/foo.md",
      ]),
    );

    pathsTraversal = join(root, "traversal.txt");
    writeFileSync(pathsTraversal, ".agents/rounds/../eval/qa/cases.json\n");

    spawnSync("git", ["init", "-q"], { cwd: root });
  });

  afterAll(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it.skipIf(!hasRg && !process.env.CI)(
    "classifies top-level ledgers, nested files, sibling citations, ancestor-dir citations, and zero-citation candidates with sorted byScope keys",
    () => {
      expect(hasRg, "ripgrep must be installed in CI").toBe(true);
      const report = scanRoundPaths({ repoDir: root, pathsFile: pathsJsonArray });
      expect(report.mode).toBe("paths-file");
      expect(report.summary).toEqual({
        total: 11,
        cited: 6,
        citedDirect: 3,
        citedDirectoryOnly: 3,
        uncited: 5,
      });

      expect(report.uncited.map((entry) => entry.path)).toEqual([
        ".agents/rounds/2026-08-28-synthetic-uncited.md",
        ".agents/rounds/2026-10-01-synthetic-backlog/README.md",
        ".agents/rounds/2026-10-01-synthetic-backlog/REPORT.md",
        ".agents/rounds/2026-10-02-synthetic-routing/unused.mjs",
        ".agents/rounds/2026-10-09-synthetic-backlog/other.mjs",
      ]);

      const topLedger = report.cited.find((e) => e.path === ".agents/rounds/2026-08-29-demo.md");
      expect(topLedger.matchToken).toBe("2026-08-29-demo.md");
      expect(Object.keys(topLedger.byScope)).toEqual(["eval/qa/corpus", "improvements"]);
      expect(topLedger.byScope).toEqual({
        "eval/qa/corpus": { files: 1, matches: 1 },
        improvements: { files: 1, matches: 1 },
      });
      expect(topLedger.dirCitations).toEqual([]);

      const siblingCited = report.cited.find((e) => e.path === ".agents/rounds/2026-10-13-synthetic-followup/review-rs2.md");
      expect(siblingCited.totalFiles).toBe(1);
      expect(siblingCited.byScope).toEqual({ improvements: { files: 1, matches: 1 } });

      const holdoutNested = report.cited.find((e) => e.path === ".agents/rounds/2026-10-28-synthetic-repair/foo.md");
      expect(holdoutNested.byScope).toEqual({ "eval/holdout-cases.json": { files: 1, matches: 1 } });
      expect(holdoutNested.dirCitations).toEqual([]);

      const folderProtected = report.cited.find((e) => e.path === ".agents/rounds/2026-10-08-synthetic-round/sub/notes.txt");
      expect(folderProtected.totalFiles).toBe(0);
      expect(folderProtected.dirCitations).toEqual([
        {
          dir: "2026-10-08-synthetic-round/",
          totalFiles: 1,
          totalMatches: 1,
          byScope: { "eval/qa/corpus": { files: 1, matches: 1 } },
        },
      ]);

      const subFolderProtected = report.cited.find((e) => e.path === ".agents/rounds/2026-10-09-synthetic-backlog/routing-design/diff.patch");
      expect(subFolderProtected.totalFiles).toBe(0);
      expect(subFolderProtected.dirCitations).toEqual([
        {
          dir: "2026-10-09-synthetic-backlog/routing-design/",
          totalFiles: 1,
          totalMatches: 1,
          byScope: { "eval/protocol-history-blind-cases-v2.json": { files: 1, matches: 1 } },
        },
      ]);
    },
  );

  it.skipIf(!hasRg && !process.env.CI)(
    "supports newline, JSON array, --json-key, and symlinked script invocation with --check and zero content/case-path leakage",
    { timeout: 30_000 },
    () => {
      expect(hasRg, "ripgrep must be installed in CI").toBe(true);
      const invocations = [
        { args: ["--repo", root, "--paths-file", pathsTxt], expectedStatus: 0 },
        { args: ["--repo", root, "--paths-file", pathsTxt, "--uncited"], expectedStatus: 0 },
        { args: ["--repo", root, "--paths-file", pathsJsonArray, "--cited"], expectedStatus: 0 },
        { args: ["--repo", root, "--paths-file", pathsJsonObj, "--json-key", "prune_tiers.A-closed-rounds", "--json"], expectedStatus: 0 },
        { args: ["--repo", root, "--paths-file", pathsJsonArray, "--check"], expectedStatus: 1 },
        { args: ["--repo", root, "--paths-file", pathsCitedOnly, "--check"], expectedStatus: 0 },
      ];

      for (const { args, expectedStatus } of invocations) {
        const cli = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
        expect(cli.status, args.join(" ")).toBe(expectedStatus);
        const combined = `${cli.stdout}\n${cli.stderr}`;
        expect(combined.includes(CASE_CANARY), `case canary leaked for ${args.join(" ")}`).toBe(false);
        expect(combined.includes(ROUND_CANARY), `round canary leaked for ${args.join(" ")}`).toBe(false);
        expect(combined.includes("q-secret-paths-case"), `case filename leaked for ${args.join(" ")}`).toBe(false);
      }

      // Invoking the script through a symlinked path must still execute main() (never fail open).
      const linkDir = mkdtempSync(join(tmpdir(), "round-script-link-"));
      try {
        const symlinkedScript = join(linkDir, "scanner-link.mjs");
        symlinkSync(SCRIPT, symlinkedScript);
        const viaLink = spawnSync(process.execPath, [symlinkedScript, "--repo", root, "--paths-file", pathsJsonArray, "--check"], {
          encoding: "utf8",
        });
        expect(viaLink.status).toBe(1);
        expect(viaLink.stdout).toContain("Round candidate files: 11 total, 6 cited (3 direct, 3 directory-only), 5 uncited");
      } finally {
        rmSync(linkDir, { recursive: true, force: true });
      }

      const jsonRun = spawnSync(
        process.execPath,
        [SCRIPT, "--repo", root, "--paths-file", pathsJsonObj, "--json-key", "prune_tiers.A-closed-rounds", "--json"],
        { encoding: "utf8" },
      );
      const parsed = JSON.parse(jsonRun.stdout);
      expect(parsed.summary).toEqual({
        total: 11,
        cited: 6,
        citedDirect: 3,
        citedDirectoryOnly: 3,
        uncited: 5,
      });

      const summaryRun = spawnSync(process.execPath, [SCRIPT, "--repo", root, "--paths-file", pathsCitedOnly, "--check"], {
        encoding: "utf8",
      });
      expect(summaryRun.status).toBe(0);
      expect(summaryRun.stdout).toContain("Round candidate files: 4 total, 4 cited (3 direct, 1 directory-only), 0 uncited");
    },
  );

  it("invokes rg without -u, --no-ignore, or positive globs in both modes", () => {
    const stubBin = mkdtempSync(join(tmpdir(), "rg-args-log-"));
    const logFile = join(stubBin, "rg-args.log");
    try {
      const stubRg = join(stubBin, "rg");
      writeFileSync(
        stubRg,
        `#!/bin/sh\nprintf '%s\\n' "$*" >> "${logFile}"\nexit 1\n`,
      );
      chmodSync(stubRg, 0o755);

      const env = { ...process.env, PATH: `${stubBin}:${process.env.PATH ?? ""}` };
      const pathsRun = spawnSync(process.execPath, [SCRIPT, "--repo", root, "--paths-file", pathsCitedOnly], {
        encoding: "utf8",
        env,
      });
      expect(pathsRun.status).toBe(0);

      const logged = readFileSync(logFile, "utf8").trim().split("\n");
      expect(logged.length).toBeGreaterThan(0);
      for (const line of logged) {
        expect(line).toMatch(/^--hidden -g !\.git --with-filename --count-matches --color never -e /);
        expect(line).not.toMatch(/(^| )(-u|--unrestricted|--no-ignore)/);
      }
    } finally {
      rmSync(stubBin, { recursive: true, force: true });
    }
  });

  it("rejects traversal paths, protected --paths-file targets, malformed flags, and missing protected scopes via CLI", () => {
    const traversalRun = spawnSync(process.execPath, [SCRIPT, "--repo", root, "--paths-file", pathsTraversal], {
      encoding: "utf8",
    });
    expect(traversalRun.status).toBe(1);
    expect(traversalRun.stderr).toMatch(/path traversal \("\.\."\) is not allowed/);

    // Direct or symlinked --paths-file pointing at a protected case path must be rejected before reading.
    const protectedTarget = join(root, "eval/holdout-cases.json");
    const protectedRun = spawnSync(process.execPath, [SCRIPT, "--repo", root, "--paths-file", protectedTarget], {
      encoding: "utf8",
    });
    expect(protectedRun.status).toBe(1);
    expect(protectedRun.stderr).toMatch(/must not point inside a protected case or golden-round path/);
    expect(protectedRun.stderr.includes(CASE_CANARY)).toBe(false);

    const symlinkToProtected = join(root, "sneaky-paths.json");
    symlinkSync(protectedTarget, symlinkToProtected);
    const symlinkProtectedRun = spawnSync(process.execPath, [SCRIPT, "--repo", root, "--paths-file", symlinkToProtected], {
      encoding: "utf8",
    });
    expect(symlinkProtectedRun.status).toBe(1);
    expect(symlinkProtectedRun.stderr).toMatch(/must not point inside a protected case or golden-round path/);
    expect(symlinkProtectedRun.stderr.includes(CASE_CANARY)).toBe(false);

    for (const args of [
      ["--paths-file"],
      ["--paths-file", "--json"],
      ["--json-key", "prune_tiers.A-closed-rounds"],
      ["--paths-file", pathsJsonObj, "--json-key"],
      ["--paths-file", pathsJsonObj, "--json-key", "--json"],
    ]) {
      const cli = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
      expect(cli.status, args.join(" ")).toBe(1);
      expect(cli.stderr).toMatch(/^find-uncited-golden-round-json failed:/);
    }

    expect(() =>
      scanRoundPaths({
        repoDir: root,
        paths: [".agents/rounds/2026-08-28-synthetic-uncited.md"],
        searchScopes: ["eval/qa/corpus", "eval/does-not-exist.json"],
      }),
    ).toThrow(/missing search scopes: eval\/does-not-exist\.json/);
  });
});
