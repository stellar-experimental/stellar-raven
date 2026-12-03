import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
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
});
