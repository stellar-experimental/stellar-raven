/**
 * Verifies scripts/diff-pins.mjs prints the full body of newly added pinned files
 * (not just a header), since skill bodies are unvendored and reviewed through this diff.
 */
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readSkillFile } from "../scripts/lib/skill-mirror.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST = join(ROOT, "ecosystem-skills/MANIFEST.json");

function runDiff(oldManifest: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), "diff-pins-"));
  try {
    const oldPath = join(dir, "old.json");
    writeFileSync(oldPath, JSON.stringify(oldManifest));
    return execFileSync(process.execPath, [join(ROOT, "scripts/diff-pins.mjs"), oldPath, MANIFEST], {
      encoding: "utf8",
      timeout: 60_000,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("diff-pins.mjs — the re-pin review gate", () => {
  it("prints the full body of a file that is new since the old pin", async () => {
    const manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
    // "Old" manifest = today's, minus one file. That file is then NEW, exactly
    // as it would be after an upstream addition or a rename's incoming half.
    let chosen: { source: any; skill: any; file: { path: string; size: number; sha: string } } | undefined;
    for (const source of manifest.sources) {
      for (const skill of source.skills) {
        const file = (skill.files ?? []).find((f: { path: string }) => f.path.endsWith(".md"));
        if (file) {
          chosen = { source, skill, file };
          break;
        }
      }
      if (chosen) break;
    }
    expect(chosen).toBeDefined();
    const { source, skill, file } = chosen!;
    const expectedText = await readSkillFile(source, skill.name, file);
    skill.files = skill.files.filter((f: { path: string }) => f.path !== file.path);

    const out = runDiff(manifest);
    const key = `${source.id}/${skill.name}/${file.path}`;
    expect(out).toContain(`### NEW ${key}`);
    // The body itself, not just the header: every non-empty line of a new file is
    // incoming prompt input and arrives as an addition in order.
    expect(out).toMatch(new RegExp(`^\\+\\+\\+ b/${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"));
    const expectedNonEmpty = expectedText.split("\n").filter(Boolean).map((line: string) => `+ ${line}`);
    expect(expectedNonEmpty.length).toBeGreaterThan(0);
    const emittedNonEmpty = out.split("\n").filter((line) => line.startsWith("+ ") && line !== "+ ");
    expect(emittedNonEmpty).toEqual(expectedNonEmpty);
  }, 60_000);

  it("reports no change when both sides are the same pin", () => {
    expect(runDiff(JSON.parse(readFileSync(MANIFEST, "utf8")))).toContain("No skill body changed.");
  }, 60_000);
});
