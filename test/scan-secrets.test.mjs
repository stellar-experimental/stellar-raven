import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { scanRows } from "../scripts/scan-secrets.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Build synthetic token fixtures at runtime so no literal token ever sits in source.
const ngKey = () => ["llk", "AbCdEf0123456789_-ZyXwVu98765432"].join("_");
const ngBreakglassKey = () => ["llk", "breakglass", "AbCdEf0123456789_-ZyXwVu98765432"].join("_");
const v1Key = () => ["llmcp", "AbCdEf0123456789_-ZyXw"].join("_");

describe("scan-secrets Layer C Lumenloop token patterns", () => {
  it("flags NG llk_ and breakglass keys in prose, headers, JSON, and URLs", () => {
    const k = ngKey();
    const bg = ngBreakglassKey();
    const samples = [
      { file: "docs/notes.md", line: 1, text: `Use key ${k}.` },
      { file: "docs/notes.md", line: 2, text: `Authorization: Bearer ${k}` },
      { file: "config.json", line: 3, text: `{"value":"${k}"}` },
      { file: "docs/notes.md", line: 4, text: `https://example.test/?k=${bg}&x=1` }
    ];
    const findings = scanRows(samples);
    expect(findings.map((f) => [f.line, f.kind])).toEqual([
      [1, "Lumenloop NG API key"],
      [2, "Lumenloop NG API key"],
      [3, "Lumenloop NG API key"],
      [4, "Lumenloop NG API key"]
    ]);
  });

  it("flags legacy llmcp_ keys in prose and config", () => {
    const legacy = v1Key();
    const findings = scanRows([
      { file: "README.md", line: 10, text: `Bearer ${legacy}` },
      { file: "src/foo.ts", line: 11, text: `const x = "${legacy}";` }
    ]);
    expect(findings.map((f) => [f.line, f.kind])).toEqual([
      [10, "Lumenloop V1 API key"],
      [11, "Lumenloop V1 API key"]
    ]);
  });

  it("ignores short prefix docs, placeholders, and secret-scan:allow lines", () => {
    const k = ngKey();
    const findings = scanRows([
      { file: "README.md", line: 1, text: "Keys start with `llk_` or `llmcp_`." },
      { file: "README.md", line: 2, text: "Prefix metadata: llk_123456 and llmcp_123456." },
      { file: "README.md", line: 3, text: `not_a_key_prefix_${k}` },
      { file: "README.md", line: 4, text: `${k}extra` },
      { file: "README.md", line: 5, text: `synthetic ${k} // secret-scan:allow` }
    ]);
    expect(findings).toEqual([]);
  });

  it("still executes its CLI entrypoint when invoked through a symlink", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "scan-secrets-link-"));
    try {
      const link = path.join(dir, "scan-secrets-link.mjs");
      symlinkSync(path.join(ROOT, "scripts/scan-secrets.mjs"), link);
      const out = execFileSync(process.execPath, [link, "--help"], { encoding: "utf8" });
      expect(out).toContain("Usage: node scripts/scan-secrets.mjs");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("catches secrets added during git mv, pure renames to .env, and non-ASCII filenames in staged mode", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "scan-secrets-git-"));
    try {
      mkdirSync(path.join(dir, "scripts"), { recursive: true });
      copyFileSync(path.join(ROOT, "scripts/scan-secrets.mjs"), path.join(dir, "scripts/scan-secrets.mjs"));
      copyFileSync(path.join(ROOT, "scripts/check-private-usage.mjs"), path.join(dir, "scripts/check-private-usage.mjs"));
      const git = (...args) =>
        execFileSync("git", args, {
          cwd: dir,
          encoding: "utf8",
          env: {
            ...process.env,
            GIT_AUTHOR_NAME: "t",
            GIT_AUTHOR_EMAIL: "t@e.invalid",
            GIT_COMMITTER_NAME: "t",
            GIT_COMMITTER_EMAIL: "t@e.invalid"
          }
        });
      git("init", "-q");
      writeFileSync(path.join(dir, "notes.txt"), "line1\nline2\nline3\nline4\nline5\n");
      writeFileSync(path.join(dir, "plain.txt"), "hello\n");
      git("add", ".");
      git("commit", "-q", "-m", "base");

      // 1) Rename with spaces + non-ASCII + Layer D assignment (verifies trailing git tab stripped for .ts ext)
      git("mv", "notes.txt", "café notes.ts");
      const syntheticSecret = ["Zx9", "Qp7Lm2", "Vn4Kr8", "Wd6Yb1Tz3"].join("");
      writeFileSync(path.join(dir, "café notes.ts"), `line1\nline2\nline3\nline4\nline5\nconst api_key = "${syntheticSecret}";\n`);
      git("add", "café notes.ts");
      const r1 = spawnSync(process.execPath, [path.join(dir, "scripts/scan-secrets.mjs"), "--staged"], {
        cwd: dir,
        encoding: "utf8"
      });
      expect(r1.status).toBe(1);
      expect(r1.stderr).toContain("café notes.ts");
      expect(r1.stderr).toContain("secret-looking assignment");

      // Reset and test 2) Pure rename into .env
      git("reset", "--hard", "-q");
      git("mv", "plain.txt", ".env");
      const r2 = spawnSync(process.execPath, [path.join(dir, "scripts/scan-secrets.mjs"), "--staged"], {
        cwd: dir,
        encoding: "utf8"
      });
      expect(r2.status).toBe(1);
      expect(r2.stderr).toContain("env file staged");

      // Reset and test 3) Added line beginning with `++ ` inside a hunk is not mistaken for a diff header
      git("reset", "--hard", "-q");
      const awsKey = ["AKIA", "7G5K9M2P4R8T6V3X"].join("");
      writeFileSync(path.join(dir, "plain.txt"), `hello\n++ ${awsKey}\n`);
      git("add", "plain.txt");
      const r3 = spawnSync(process.execPath, [path.join(dir, "scripts/scan-secrets.mjs"), "--staged"], {
        cwd: dir,
        encoding: "utf8"
      });
      expect(r3.status).toBe(1);
      expect(r3.stderr).toContain("plain.txt");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});
