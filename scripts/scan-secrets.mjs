#!/usr/bin/env node
/**
 * Zero-dependency secret scanner (pre-commit hook + CI backstop under GitHub secret scanning).
 *
 * Modes: --staged (default, added lines only) | --tree (all tracked text files; NUL/binary skipped for content layers).
 * Layers:
 *   A. Block staging/tracking .env and .dev.vars.
 *   B. Exact-match live values from local .env/.dev.vars (excluding PUBLIC_KEYS).
 *   C. High-signal token formats (outside IGNORE_GLOBS).
 *   D. keyword = long literal in code/config files only.
 *
 * Escape hatches: `secret-scan:allow` on a line, or add documented public values to KNOWN_PUBLIC.
 * Exit: 0 = clean, 1 = findings, 2 = error.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Public identifier env names excluded from layer B.
const PUBLIC_KEYS = /(APPLICATION_ID|CLIENT_ID|DEV_ALLOW|_PUBLIC$|PUBLIC_)/i;

// Documented public literals exempt from layers C/D.
const KNOWN_PUBLIC = new Set([
  "VNSJF5AWIZ",                          // retired Stellar Docs Algolia Application ID (public; dated research records)
  "c932e7670879e29070e269d202fb6740",    // retired Stellar Docs DocSearch search-only key (public; dated research records)
  "yXtzs-p7TOyu9BQddSwV9g",              // Algolia-hosted MCP URL path token (documented non-secret)
]);

// Excluded from format/keyword heuristics (layers C/D); layer A applies to all tracked paths, layer B to text files.
const IGNORE_GLOBS = [
  /^eval\/corpus\//,
  // Public per-case SHA-256 maps include ids ending in "auth"/"token".
  /^eval\/qa\/consistency-register\.json$/,
  /\.(gz|zip|tar|tgz|png|jpg|jpeg|gif|pdf|webp|ico|woff2?)$/i,
];

const CODE_EXT = /\.(ts|tsx|js|mjs|cjs|json|jsonc|yml|yaml|toml|sh|bash|env|ini|cfg|conf)$/i;

export const PATTERNS = [
  ["private key block", /-----BEGIN (?:RSA |EC |OPENSSH |PGP |DSA )?PRIVATE KEY-----/],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ["Slack token", /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
  ["Google API key", /\bAIza[0-9A-Za-z_\-]{35}\b/],
  ["Mintlify API key", /\bmint_(?:dsc_)?[A-Za-z0-9]{20,}\b/],
  ["Lumenloop NG API key", /(?<![A-Za-z0-9_])llk_(?:breakglass_)?[A-Za-z0-9_-]{32}(?![A-Za-z0-9_-])/],
  ["Lumenloop V1 API key", /(?<![A-Za-z0-9_])llmcp_[A-Za-z0-9_-]{16,}(?![A-Za-z0-9_-])/],
  ["OpenAI/Anthropic-style key", /\b(?:sk|rk)-[A-Za-z0-9]{20,}\b/],
  ["AWS access key id", /\bAKIA[0-9A-Z]{16}\b/],
  ["JWT", /\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\b/],
  ["Stellar secret seed", /\bS[A-D][A-Z2-7]{54}\b/],
];

// Layer D — a secret-looking assignment. Keyword on the left, a long literal on
// the right. The value filter below rejects placeholders/env-refs.
const ASSIGN =
  /\b(api[_-]?key|secret|token|password|passwd|access[_-]?key|auth|credential|private[_-]?key)\b["'\s]*[:=]\s*["'`]([^"'`\n]{16,})["'`]/i;

const PLACEHOLDER =
  /^(x+|<|\$\{|process\.env|env\.|import\.meta|your[_-]|example|redacted|placeholder|changeme|todo|dummy|test|sample|fake|null|undefined|true|false)/i;

// ── Value filter (shared by layers B & D) ─────────────────────────────────────

const looksSecret = (v) =>
  v.length >= 12 &&
  !PLACEHOLDER.test(v) &&
  !KNOWN_PUBLIC.has(v) &&
  /[A-Za-z]/.test(v) && /[0-9]/.test(v) && // mixed alnum
  new Set(v).size > 4; // not "xxxxxxxx" / "AAAA..."

// ── Load live secret values from local env files (layer B) ────────────────────

function loadLiveSecrets(root) {
  const values = [];
  for (const f of [".env", ".dev.vars"]) {
    const p = `${root}/${f}`;
    if (!existsSync(p)) continue;
    for (const line of readFileSync(p, "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (!m) continue;
      const [, key, rawVal] = m;
      if (PUBLIC_KEYS.test(key)) continue;
      let v = rawVal.trim().replace(/^["']|["']$/g, "");
      if (looksSecret(v)) values.push({ key, value: v });
    }
  }
  return values;
}

// ── Collecting content to scan ────────────────────────────────────────────────

const isIgnored = (path) => IGNORE_GLOBS.some((re) => re.test(path));

function unquoteGitPath(raw) {
  if (!(raw.startsWith('"') && raw.endsWith('"'))) return raw;
  const inner = raw.slice(1, -1);
  const bytes = [];
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch !== "\\") {
      const cp = inner.codePointAt(i);
      const str = String.fromCodePoint(cp);
      bytes.push(...Buffer.from(str, "utf8"));
      if (cp > 0xffff) i++;
      continue;
    }
    const next = inner[++i];
    if (next === undefined) break;
    if (next >= "0" && next <= "7") {
      const oct = inner.slice(i, i + 3);
      if (/^[0-7]{3}$/.test(oct)) {
        bytes.push(parseInt(oct, 8));
        i += 2;
        continue;
      }
    }
    const esc = { a: 7, b: 8, f: 12, n: 10, r: 13, t: 9, v: 11, "\\": 92, '"': 34 }[next];
    if (esc !== undefined) {
      bytes.push(esc);
    } else {
      const cp = inner.codePointAt(i);
      const str = String.fromCodePoint(cp);
      bytes.push(...Buffer.from(str, "utf8"));
      if (cp > 0xffff) i++;
    }
  }
  return Buffer.from(bytes).toString("utf8");
}

function parseDiffHeaderPath(header) {
  let raw = header.slice(4);
  if (raw === "/dev/null") return null;
  // Git appends a trailing tab to unquoted diff paths containing spaces (e.g. `+++ b/a b.ts\t`).
  if (!raw.startsWith('"') && raw.endsWith("\t")) raw = raw.slice(0, -1);
  const unquoted = unquoteGitPath(raw);
  return unquoted.startsWith("b/") ? unquoted.slice(2) : unquoted;
}

// Staged mode: parse `git diff --cached -U0 --no-renames` → added lines with file + line no.
// `--no-renames` ensures renamed files (`git mv`) are scanned as additions and `T` covers
// type changes (e.g. symlink -> regular file) so secrets cannot ride into the repo.
function stagedAdditions(root) {
  const out = execFileSync(
    "git",
    ["-c", "core.quotePath=false", "diff", "--cached", "--no-color", "-U0", "--no-renames", "--diff-filter=ACMT"],
    { cwd: root, encoding: "utf8", maxBuffer: 128 * 1024 * 1024 },
  );
  const adds = [];
  let file = null;
  let lineNo = 0;
  let inHunk = false;
  for (const line of out.split("\n")) {
    if (line.startsWith("diff --git ")) {
      file = null;
      inHunk = false;
    } else if (!inHunk && line.startsWith("+++ ")) {
      file = parseDiffHeaderPath(line);
    } else if (line.startsWith("@@ ")) {
      const m = line.match(/\+(\d+)/);
      lineNo = m ? parseInt(m[1], 10) : 0;
      inHunk = true;
    } else if (inHunk && line.startsWith("+")) {
      if (file) adds.push({ file, line: lineNo, text: line.slice(1) });
      lineNo++;
    }
  }
  return adds;
}

function trackedFiles(root) {
  return execFileSync("git", ["ls-files", "-z"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
  })
    .split("\0")
    .filter(Boolean);
}

// Tree mode: every line of every tracked, non-binary, non-ignored file.
function treeLines(root, files) {
  const rows = [];
  for (const file of files) {
    const p = `${root}/${file}`;
    let buf;
    try {
      buf = readFileSync(p);
    } catch {
      continue;
    }
    if (buf.includes(0)) continue; // binary
    const text = buf.toString("utf8");
    text.split("\n").forEach((t, i) => rows.push({ file, line: i + 1, text: t }));
  }
  return rows;
}

// Staged filenames (for layer A). `--no-renames` surfaces pure renames (e.g. `git mv foo .env`) as additions.
function stagedFiles(root) {
  return execFileSync("git", ["diff", "--cached", "--name-only", "-z", "--no-renames", "--diff-filter=ACMT"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
  })
    .split("\0")
    .filter(Boolean);
}

// ── Scan ──────────────────────────────────────────────────────────────────────

export function scanRows(rows, { live = [] } = {}) {
  const findings = [];
  const push = (f) => findings.push(f);
  for (const { file, line, text } of rows) {
    if (/secret-scan:allow/.test(text)) continue;
    // Extension from the BASENAME's last dot — "" for dotless files (e.g.
    // scripts/git-hooks/pre-commit) so layer D still covers them; a dot in a
    // parent dir (foo.bar/baz) must not be mistaken for an extension.
    const base = file.slice(file.lastIndexOf("/") + 1);
    const dot = base.lastIndexOf(".");
    const ext = dot === -1 ? "" : base.slice(dot);

    // Layer B — live .env/.dev.vars values (applies to ALL file types).
    for (const s of live)
      if (text.includes(s.value)) push({ file, line, kind: `live secret (${s.key})`, detail: "value from your .env/.dev.vars appears here" });

    if (isIgnored(file)) continue;

    // Layer C — high-signal token formats.
    for (const [label, re] of PATTERNS) {
      const m = text.match(re);
      if (m && !KNOWN_PUBLIC.has(m[0])) push({ file, line, kind: label, detail: redact(m[0]) });
    }

    // Layer D — keyword = long literal (code/config only; skip docs/prose).
    if (CODE_EXT.test(ext) || ext === "") {
      const m = text.match(ASSIGN);
      if (m && looksSecret(m[2])) push({ file, line, kind: "secret-looking assignment", detail: `${m[1]} = ${redact(m[2])}` });
    }
  }
  return findings;
}

function scan({ mode, root }) {
  const findings = [];
  const push = (f) => findings.push(f);

  // Layer A — env files must never enter git.
  const ENV_FILE = /(^|\/)(\.env|\.dev\.vars)(\..*)?$/;
  let files = null;
  if (mode === "staged") {
    for (const f of stagedFiles(root))
      if (ENV_FILE.test(f)) push({ file: f, line: 0, kind: "env file staged", detail: "secret env files must never be committed" });
  } else {
    files = trackedFiles(root);
    for (const f of files)
      if (ENV_FILE.test(f)) push({ file: f, line: 0, kind: "env file tracked", detail: "secret env file is committed to the repo" });
  }

  const live = loadLiveSecrets(root);
  const rows = mode === "staged" ? stagedAdditions(root) : treeLines(root, files);
  findings.push(...scanRows(rows, { live }));
  return findings;
}

const redact = (s) => (s.length <= 8 ? "****" : `${s.slice(0, 4)}…${s.slice(-2)} (${s.length} chars)`);

// Optional broader backstop when gitleaks is installed; non-fatal if absent.
function tryGitleaks(mode, root) {
  try {
    execFileSync("gitleaks", ["version"], { stdio: "ignore" });
  } catch {
    return null;
  }
  // Share .gitleaks.toml allowlists with IGNORE_GLOBS so public hashes do not false-positive.
  const configPath = join(root, ".gitleaks.toml");
  const configArgs = existsSync(configPath) ? ["--config", configPath] : [];
  // Keep tree mode in git-mode (`-1 --diff-merges=first-parent HEAD`): `gitleaks dir` would
  // scan untracked .env files, and plain `-1 HEAD` emits no patch on GitHub Actions PR merges.
  const args = mode === "staged"
    ? ["git", "--staged", "--redact", ...configArgs]
    : ["git", "--redact", "--log-opts=-1 --diff-merges=first-parent HEAD", ...configArgs];
  try {
    execFileSync("gitleaks", args, { cwd: root, stdio: "inherit" });
    return true;
  } catch {
    return false;
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log("Usage: node scripts/scan-secrets.mjs [--staged|--tree]\n  --staged  scan staged additions (default; used by pre-commit hook)\n  --tree    scan all tracked files (used by CI)");
    process.exit(0);
  }
  const mode = argv.includes("--tree") ? "tree" : "staged";
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();

  // Private aggregate data needs a separate boundary from credential patterns.
  execFileSync(
    process.execPath,
    [join(root, "scripts/check-private-usage.mjs"), mode === "tree" ? "--tree" : "--staged"],
    { stdio: "inherit" }
  );

  let findings;
  try {
    findings = scan({ mode, root });
  } catch (err) {
    console.error(`secret-scan: internal error — ${err.message}`);
    process.exit(2);
  }

  // Dedupe: same file+line+kind reported once (e.g. a value present in both .env
  // and .dev.vars, or a pattern matching twice on a line).
  findings = [...new Map(findings.map((f) => [`${f.file}:${f.line}:${f.kind}`, f])).values()];

  const gl = tryGitleaks(mode, root);

  if (findings.length === 0 && gl !== false) {
    const glNote = gl === true ? " (+ gitleaks)" : "";
    console.log(`secret-scan: clean${glNote} — scanned ${mode === "staged" ? "staged changes" : "all tracked files"}.`);
    process.exit(0);
  }

  if (findings.length) {
    console.error(`\n✖ secret-scan: ${findings.length} potential secret${findings.length > 1 ? "s" : ""} in ${mode === "staged" ? "staged changes" : "the tree"}:\n`);
    for (const f of findings) console.error(`  ${f.file}${f.line ? `:${f.line}` : ""}  [${f.kind}]  ${f.detail}`);
    console.error(`\n  If a hit is a false positive, append \`secret-scan:allow\` to that line, or add the literal to KNOWN_PUBLIC in scripts/scan-secrets.mjs.`);
    console.error(`  To bypass entirely (discouraged): git commit --no-verify\n`);
  }
  process.exit(1);
}

function isDirectExecution() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1]));
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  main();
}
