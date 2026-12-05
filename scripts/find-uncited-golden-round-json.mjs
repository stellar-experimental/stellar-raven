#!/usr/bin/env node
/**
 * Token-only citation scanner for `.agents/rounds/` files against protected case and
 * `improvements/` scopes.
 *
 * Default mode (no `--paths-file`):
 * - Lists every JSON file under the two golden round folders
 *   (`.agents/rounds/2026-11-02-golden-audit` and `.agents/rounds/2026-11-14-golden-coverage-audit`)
 *   and checks whether the case folders, QA companion artifacts, or `improvements/` cite each file
 *   (either directly by round-relative file path or via a round-anchored ancestor directory path).
 *
 * Generalized mode (`--paths-file <file>` [--json-key <dot.path>]):
 * - Reads an explicit list of `.agents/rounds/...` candidate file paths (JSON array of strings,
 *   JSON object field addressed via `--json-key`, or newline-delimited paths) of any extension —
 *   both top-level round ledgers (`.agents/rounds/<file>`) and nested round files
 *   (`.agents/rounds/<round>/<rel>`).
 * - Matches each candidate by its round-anchored path (`<file>` or `<round>/<rel>`) on path/token
 *   boundaries and checks every round-anchored ancestor directory (`<round>/`, `<round>/<sub>/`, ...)
 *   across all protected case scopes (including `eval/.ignore` files) and `improvements/`.
 *
 * Hard boundary:
 * - Never opens or reads any candidate file under `.agents/rounds/` or any protected case file.
 * - Searches only with `rg --hidden -g !.git --with-filename --count-matches` against explicit
 *   target paths (no `-u`, no `--no-ignore`, no positive globs).
 * - Prints only candidate paths, ancestor directory tokens, scope names, and numeric counts —
 *   never file content and never individual case paths.
 */
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { loadEntries } from "./agent-hooks/case-search-guard.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const ROUND_PREFIX = ".agents/rounds/";

export const DEFAULT_ROUND_DIRS = [
  ".agents/rounds/2026-11-02-golden-audit",
  ".agents/rounds/2026-11-14-golden-coverage-audit",
];

export const DEFAULT_SEARCH_SCOPES = [
  "eval/qa/corpus",
  "eval/corpus",
  "eval/qa/consistency-register.json",
  "eval/qa/source-sentinels.json",
  "eval/qa/lifecycle-registry.json",
  "eval/qa/reviewed",
  "eval/qa/cases.json",
  "eval/qa/sample.json",
  "eval/qa/tool-cases.json",
  "improvements",
];

export const DEFAULT_PATHS_SEARCH_SCOPES = [
  ...DEFAULT_SEARCH_SCOPES,
  "eval/holdout-cases.json",
  "eval/protocol-history-blind-cases.json",
  "eval/protocol-history-blind-cases-v2.json",
];

const USAGE =
  "Usage: node scripts/find-uncited-golden-round-json.mjs [--repo <dir>] [--paths-file <file> [--json-key <dot.path>]] [--uncited|--cited|--json] [--check]";

function toPosix(filePath) {
  return filePath.replaceAll("\\", "/");
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Regex matching a round-relative path token (e.g. `map/taxonomy.json`, `audit/audit-assets.json`,
 * `rejudge-set.json`) on path/token boundaries. Matches both full repo-relative paths
 * (`.agents/rounds/<round>/<rel>`) and relative references (`<rel>`), including sentence-ending
 * periods (e.g. `soroban-04.json.`), while rejecting partial-name substrings (e.g. `gap/gap-1.json`
 * will not match `gap/gap-1.slots.json`, `other-gap/gap-1.json`, or `gap/gap-1.json.bak`).
 *
 * Matching by `roundRelative` is intentionally conservative: if two rounds ever shared the same
 * round-relative path, both stay marked cited so an ambiguous relative reference cannot be dropped.
 */
export function citationPattern(roundRelative) {
  return `(^|[^A-Za-z0-9._-])${escapeRegExp(roundRelative)}($|[^A-Za-z0-9._-]|\\.($|[^A-Za-z0-9_-]))`;
}

/**
 * Regex matching a round-anchored directory citation (e.g. `2026-11-14-golden-coverage-audit/gap/`
 * followed by a closing quote, punctuation, whitespace, wildcard, or end-of-line), while rejecting
 * specific file paths inside that directory (`2026-11-14-golden-coverage-audit/gap/gap-1.json`).
 */
export function directoryCitationPattern(roundAnchoredDir) {
  const normalized = toPosix(roundAnchoredDir).replace(/\/+$/, "");
  return `(^|[^A-Za-z0-9._-])${escapeRegExp(normalized)}/($|[^A-Za-z0-9._-]|\\.($|[^A-Za-z0-9_-]))`;
}

/**
 * Regex matching a sibling-relative citation on the same line as a round-anchored `<round>/` token
 * (e.g. `.agents/rounds/2026-10-13-improvements-followup/review-rs-astra.md and review-rs2-astra.md.`
 * or `.../2026-11-02-mintlify-migration/responsefield-rank.json (script rf-rank.mjs)`).
 * Returns `null` for top-level files directly under `.agents/rounds/` (no round folder).
 * Excludes `/` immediately before the bare basename so path-prefixed unrelated files
 * (e.g. `eval/qa/README.md`) do not false-match on a line that happens to mention `<round>/`.
 */
export function siblingCitationPattern(roundAnchoredPath) {
  const parts = roundAnchoredPath.split("/");
  if (parts.length <= 1) return null;
  const roundName = escapeRegExp(parts[0]);
  const fileBase = escapeRegExp(parts[parts.length - 1]);
  const baseAfterRound = `${roundName}/.*[^A-Za-z0-9._/-]${fileBase}($|[^A-Za-z0-9._-]|\\.($|[^A-Za-z0-9_-]))`;
  const roundAfterBase = `(?:[^A-Za-z0-9._-]|\\.[^A-Za-z0-9_-])(?:.*[^A-Za-z0-9._-])?${roundName}/`;
  return `((^|[^A-Za-z0-9._-])${baseAfterRound})|((^|[^A-Za-z0-9._/-])${fileBase}${roundAfterBase})`;
}

/**
 * Return every round-anchored ancestor directory for a candidate entry, from the round root down
 * to the file's parent directory (e.g. `["2026-11-14-golden-coverage-audit", "2026-11-14-golden-coverage-audit/gap"]`).
 */
export function ancestorRoundDirs(candidate) {
  const roundName = basename(candidate.roundDir);
  const dirs = [roundName];
  const parts = candidate.roundRelative.split("/").slice(0, -1);
  let prefix = roundName;
  for (const part of parts) {
    prefix = `${prefix}/${part}`;
    dirs.push(prefix);
  }
  return dirs;
}

/**
 * Return every round-anchored ancestor directory for a round-anchored path (`<file>` or `<round>/<rel>`).
 * Top-level files directly under `.agents/rounds/` (e.g. `2026-08-29-golden-truth-session-3.md`)
 * have no round-folder ancestor and return `[]`; nested files return every ancestor folder starting
 * at the top-level round directory (e.g. `2026-10-28-routing-repair/verify/final.md` returns
 * `["2026-10-28-routing-repair", "2026-10-28-routing-repair/verify"]`).
 */
export function ancestorRoundDirsForPath(roundAnchoredPath) {
  const parts = roundAnchoredPath.split("/");
  if (parts.length <= 1) return [];
  const dirs = [];
  let prefix = "";
  for (let i = 0; i < parts.length - 1; i++) {
    prefix = prefix ? `${prefix}/${parts[i]}` : parts[i];
    dirs.push(prefix);
  }
  return dirs;
}

/**
 * Validate a candidate path from `--paths-file` without echoing raw untrusted input on errors.
 * Every candidate must be a `.agents/rounds/...` file path with no `..` traversal, `.` segments,
 * empty segments, backslashes, or control characters, and must not resolve to a directory or
 * symlink when present on disk. Returns `{ path, matchToken }` where `matchToken` is the
 * round-anchored path (`<file>` or `<round>/<rel>`).
 */
export function validateRoundCandidatePath(rawPath, repoDir = REPO_ROOT, entryLabel = "entry") {
  if (typeof rawPath !== "string") {
    throw new Error(`invalid round candidate path at ${entryLabel}: expected a string`);
  }
  if (rawPath.length === 0 || rawPath !== rawPath.trim()) {
    throw new Error(`invalid round candidate path at ${entryLabel}: empty or whitespace-padded path`);
  }
  if (/[\x00-\x1f\x7f\s\u2028\u2029\\]/.test(rawPath)) {
    throw new Error(`invalid round candidate path at ${entryLabel}: whitespace, backslashes, and control characters are not allowed`);
  }
  if (rawPath.split("/").includes("..")) {
    throw new Error(`invalid round candidate path at ${entryLabel}: path traversal ("..") is not allowed`);
  }
  if (!rawPath.startsWith(ROUND_PREFIX)) {
    throw new Error(`invalid round candidate path at ${entryLabel}: must start with "${ROUND_PREFIX}"`);
  }

  const matchToken = rawPath.slice(ROUND_PREFIX.length);
  if (matchToken.length === 0 || matchToken.endsWith("/")) {
    throw new Error(`invalid round candidate path at ${entryLabel}: must name a file under "${ROUND_PREFIX}"`);
  }

  const segments = matchToken.split("/");
  if (segments.some((seg) => seg === "" || seg === ".")) {
    throw new Error(`invalid round candidate path at ${entryLabel}: empty or "." path segments are not allowed`);
  }

  const roundsRoot = resolve(repoDir, ".agents/rounds");
  const absPath = resolve(repoDir, rawPath);
  if (!absPath.startsWith(`${roundsRoot}${sep}`)) {
    throw new Error(`invalid round candidate path at ${entryLabel}: resolved path escapes "${ROUND_PREFIX}"`);
  }

  // Check ancestor segments and target via lstatSync (not existsSync) so dangling symlinks
  // and paths under symlinked ancestor directories are also rejected.
  let currentPath = roundsRoot;
  for (let i = 0; i < segments.length; i++) {
    currentPath = join(currentPath, segments[i]);
    let stat = null;
    try {
      stat = lstatSync(currentPath);
    } catch (error) {
      if (error && typeof error === "object" && error.code === "ENOENT") break;
      throw error;
    }
    if (stat.isSymbolicLink()) {
      throw new Error(`invalid round candidate path at ${entryLabel}: symlinks are not allowed`);
    }
    if (i === segments.length - 1 && stat.isDirectory()) {
      throw new Error(`invalid round candidate path at ${entryLabel}: expected a file, not a directory`);
    }
  }

  return { path: rawPath, matchToken };
}

function tryRealpath(filePath) {
  try {
    return realpathSync(filePath);
  } catch {
    return resolve(filePath);
  }
}

function assertPathsFileNotProtected(pathsFile, repoDir) {
  const candidates = new Set([resolve(pathsFile), tryRealpath(pathsFile)]);
  const protectedPaths = new Set();

  for (const scope of DEFAULT_PATHS_SEARCH_SCOPES) {
    if (scope === "improvements") continue;
    const abs = resolve(repoDir, scope);
    protectedPaths.add(abs);
    protectedPaths.add(tryRealpath(abs));
  }
  for (const roundDir of DEFAULT_ROUND_DIRS) {
    const abs = resolve(repoDir, roundDir);
    protectedPaths.add(abs);
    protectedPaths.add(tryRealpath(abs));
  }
  try {
    for (const entry of loadEntries(repoDir)) {
      protectedPaths.add(resolve(entry.path));
      protectedPaths.add(tryRealpath(entry.path));
    }
  } catch {
    // Synthetic repos without all `.ignore` files still enforce the default protected scopes above.
  }

  for (const target of candidates) {
    for (const protectedPath of protectedPaths) {
      if (target === protectedPath || target.startsWith(`${protectedPath}${sep}`)) {
        throw new Error("paths file must not point inside a protected case or golden-round path");
      }
    }
  }
}

/**
 * Load raw candidate path strings from a `--paths-file` (JSON array of strings, JSON object field
 * addressed by `--json-key`, or newline-delimited list ignoring blank lines and `#` comments).
 * Never echoes raw file content in error messages.
 */
export function loadCandidatePathsFile(pathsFile, { jsonKey } = {}) {
  if (!existsSync(pathsFile)) {
    throw new Error(`paths file does not exist: ${pathsFile}`);
  }
  let raw;
  try {
    raw = readFileSync(pathsFile, "utf8");
  } catch (error) {
    throw new Error(`failed to read paths file: ${error instanceof Error ? error.code ?? "read error" : "read error"}`);
  }

  const trimmed = raw.trim();
  const isJson = Boolean(jsonKey) || pathsFile.toLowerCase().endsWith(".json") || trimmed.startsWith("[") || trimmed.startsWith("{");

  let rawPaths;
  if (isJson) {
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error("failed to parse JSON paths file");
    }

    if (jsonKey) {
      const segments = jsonKey.split(".");
      if (segments.some((seg) => seg.length === 0)) {
        throw new Error(`invalid --json-key: "${jsonKey}"`);
      }
      let current = parsed;
      for (const seg of segments) {
        if (!current || typeof current !== "object" || Array.isArray(current) || !Object.hasOwn(current, seg)) {
          throw new Error(`JSON paths file does not contain key "${jsonKey}"`);
        }
        current = current[seg];
      }
      if (!Array.isArray(current)) {
        throw new Error(`JSON paths file value at "${jsonKey}" is not an array`);
      }
      rawPaths = current;
    } else {
      if (!Array.isArray(parsed)) {
        throw new Error("JSON paths file must be a JSON array of strings (or pass --json-key)");
      }
      rawPaths = parsed;
    }
  } else {
    rawPaths = [];
    for (const line of raw.split(/\r?\n/)) {
      const cleaned = line.trim();
      if (!cleaned || cleaned.startsWith("#")) continue;
      rawPaths.push(cleaned);
    }
  }

  if (rawPaths.length === 0) {
    throw new Error("paths file contained no candidate paths");
  }
  return rawPaths;
}

/**
 * Walk the golden round directories and list `.json` files without opening them.
 * Skips symlinks. Returns sorted entries: `{ path, roundDir, roundRelative }`.
 */
export function listRoundJsonFiles(repoDir = REPO_ROOT, roundDirs = DEFAULT_ROUND_DIRS) {
  const candidates = [];
  for (const roundDir of roundDirs) {
    const normalizedRound = toPosix(roundDir).replace(/\/+$/, "");
    const absRound = resolve(repoDir, normalizedRound);
    if (!existsSync(absRound)) continue;

    const stack = [absRound];
    while (stack.length > 0) {
      const current = stack.pop();
      const entries = readdirSync(current, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        const absEntry = join(current, entry.name);
        if (entry.isDirectory()) {
          stack.push(absEntry);
        } else if (entry.isFile() && entry.name.endsWith(".json")) {
          const repoRel = toPosix(relative(repoDir, absEntry));
          const roundRelative = toPosix(relative(absRound, absEntry));
          candidates.push({ path: repoRel, roundDir: normalizedRound, roundRelative });
        }
      }
    }
  }
  candidates.sort((a, b) => a.path.localeCompare(b.path));
  return candidates;
}

function matchScope(filePath, scopesBySpecificity) {
  const normalized = toPosix(filePath).replace(/^\.\//, "");
  for (const scope of scopesBySpecificity) {
    if (normalized === scope || normalized.startsWith(`${scope}/`)) return scope;
  }
  return null;
}

/**
 * Run token-only `rg --hidden -g !.git --with-filename --count-matches` for one or more patterns
 * across explicit scopes. Returns `{ totalFiles, totalMatches, byScope }` with sorted `byScope`
 * keys, never storing or returning file content or individual case paths.
 */
function countCitationsWithRg(repoDir, patternOrPatterns, scopes) {
  const patterns = (Array.isArray(patternOrPatterns) ? patternOrPatterns : [patternOrPatterns]).filter(Boolean);
  const scopesBySpecificity = [...scopes].sort((a, b) => b.length - a.length);
  const result = spawnSync(
    "rg",
    [
      "--hidden",
      "-g",
      "!.git",
      "--with-filename",
      "--count-matches",
      "--color",
      "never",
      ...patterns.flatMap((pattern) => ["-e", pattern]),
      "--",
      ...scopes,
    ],
    {
      cwd: repoDir,
      encoding: "utf8",
      env: { ...process.env, RIPGREP_CONFIG_PATH: "" },
      maxBuffer: 16 * 1024 * 1024,
    },
  );

  if (result.error) {
    throw new Error(`failed to run rg: ${result.error.code ?? result.error.message}`);
  }
  if (result.status !== 0 && result.status !== 1) {
    // Raw rg stderr is intentionally omitted because it can contain case-bearing file paths.
    const stderrLines = result.stderr ? result.stderr.trim().split("\n").filter(Boolean).length : 0;
    const detail = stderrLines > 0 ? ` (${stderrLines} stderr line(s) suppressed)` : "";
    throw new Error(`rg exited with status ${result.status}${detail}`);
  }

  const byScope = {};
  let totalFiles = 0;
  let totalMatches = 0;

  if (result.status === 0 && result.stdout) {
    for (const rawLine of result.stdout.split("\n")) {
      const line = rawLine.trim();
      if (!line) continue;
      const sepIndex = line.lastIndexOf(":");
      if (sepIndex <= 0) continue;
      const matchedPath = line.slice(0, sepIndex);
      const count = Number.parseInt(line.slice(sepIndex + 1), 10);
      if (!Number.isFinite(count) || count <= 0) continue;

      const scope = matchScope(matchedPath, scopesBySpecificity) ?? "other";
      byScope[scope] ??= { files: 0, matches: 0 };
      byScope[scope].files += 1;
      byScope[scope].matches += count;
      totalFiles += 1;
      totalMatches += count;
    }
  }

  const sortedByScope = Object.fromEntries(Object.entries(byScope).sort(([a], [b]) => a.localeCompare(b)));
  return { totalFiles, totalMatches, byScope: sortedByScope };
}

function validateSearchScopes(repoDir, searchScopes) {
  const normalizedScopes = searchScopes.map((scope) => toPosix(scope).replace(/\/+$/, ""));
  if (normalizedScopes.length === 0) {
    throw new Error("no search scopes were configured");
  }
  const missingScopes = normalizedScopes.filter((scope) => !existsSync(resolve(repoDir, scope)));
  if (missingScopes.length > 0) {
    throw new Error(`missing search scopes: ${missingScopes.join(", ")}`);
  }
  return normalizedScopes;
}

function runCitationScan({ repoDir, normalizedScopes, candidates, getPatterns, getAncestorDirs, buildEntry }) {
  // Scan each distinct round-anchored ancestor directory once so a directory-level provenance
  // citation (e.g. `2026-11-14-golden-coverage-audit/gap/` or `2026-10-08-routing-repair/`)
  // protects every candidate file inside it.
  const uniqueAncestorDirs = new Set();
  for (const candidate of candidates) {
    for (const dir of getAncestorDirs(candidate)) {
      uniqueAncestorDirs.add(dir);
    }
  }
  const dirCountsMap = new Map();
  for (const dir of [...uniqueAncestorDirs].sort()) {
    const counts = countCitationsWithRg(repoDir, directoryCitationPattern(dir), normalizedScopes);
    if (counts.totalFiles > 0) {
      dirCountsMap.set(dir, counts);
    }
  }

  const cited = [];
  const uncited = [];

  for (const candidate of candidates) {
    const counts = countCitationsWithRg(repoDir, getPatterns(candidate), normalizedScopes);
    const dirCitations = [];
    for (const dir of getAncestorDirs(candidate)) {
      const dirCounts = dirCountsMap.get(dir);
      if (dirCounts) {
        dirCitations.push({
          dir: `${dir}/`,
          totalFiles: dirCounts.totalFiles,
          totalMatches: dirCounts.totalMatches,
          byScope: dirCounts.byScope,
        });
      }
    }

    const entry = buildEntry(candidate, counts, dirCitations);

    if (counts.totalFiles > 0 || dirCitations.length > 0) {
      cited.push(entry);
    } else {
      uncited.push(entry);
    }
  }

  return {
    summary: {
      total: candidates.length,
      cited: cited.length,
      citedDirect: cited.filter((entry) => entry.totalFiles > 0).length,
      citedDirectoryOnly: cited.filter((entry) => entry.totalFiles === 0 && entry.dirCitations.length > 0).length,
      uncited: uncited.length,
    },
    cited,
    uncited,
  };
}

/**
 * Classify every JSON file under `roundDirs` as cited or uncited across `searchScopes`.
 * Fails closed if any search scope or round directory is missing so a path move cannot silently
 * mark cited files as uncited.
 */
export function scanGoldenRoundJson({
  repoDir = REPO_ROOT,
  roundDirs = DEFAULT_ROUND_DIRS,
  searchScopes = DEFAULT_SEARCH_SCOPES,
} = {}) {
  const normalizedRounds = roundDirs.map((dir) => toPosix(dir).replace(/\/+$/, ""));
  if (normalizedRounds.length === 0) {
    throw new Error("no golden round directories were configured");
  }
  const missingRounds = normalizedRounds.filter((dir) => !existsSync(resolve(repoDir, dir)));
  if (missingRounds.length > 0) {
    throw new Error(`missing golden round directories: ${missingRounds.join(", ")}`);
  }

  const normalizedScopes = validateSearchScopes(repoDir, searchScopes);
  const candidates = listRoundJsonFiles(repoDir, normalizedRounds);
  const { summary, cited, uncited } = runCitationScan({
    repoDir,
    normalizedScopes,
    candidates,
    getPatterns: (candidate) => [citationPattern(candidate.roundRelative)],
    getAncestorDirs: (candidate) => ancestorRoundDirs(candidate),
    buildEntry: (candidate, counts, dirCitations) => ({
      path: candidate.path,
      roundRelative: candidate.roundRelative,
      totalFiles: counts.totalFiles,
      totalMatches: counts.totalMatches,
      byScope: counts.byScope,
      dirCitations,
    }),
  });

  return {
    rounds: normalizedRounds,
    scopes: normalizedScopes,
    summary,
    cited,
    uncited,
  };
}

/**
 * Classify an explicit list of `.agents/rounds/...` candidate paths (of any file extension,
 * top-level ledgers or nested files) as cited or uncited across protected `searchScopes`.
 *
 * Matches each candidate by its round-anchored path (`<file>` or `<round>/<rel>`) on path/token
 * boundaries and checks every round-anchored ancestor directory (`<round>/`, `<round>/<sub>/`, ...).
 * Fails closed on invalid/traversal paths or missing search scopes.
 */
export function scanRoundPaths({
  repoDir = REPO_ROOT,
  paths,
  pathsFile,
  jsonKey,
  searchScopes = DEFAULT_PATHS_SEARCH_SCOPES,
} = {}) {
  if (paths && pathsFile) {
    throw new Error("provide either paths or pathsFile, not both");
  }
  if (!paths && !pathsFile) {
    throw new Error("either paths or pathsFile is required");
  }

  const normalizedScopes = validateSearchScopes(repoDir, searchScopes);
  if (pathsFile) {
    assertPathsFileNotProtected(pathsFile, repoDir);
  }
  const rawPaths = pathsFile ? loadCandidatePathsFile(pathsFile, { jsonKey }) : paths;
  if (!Array.isArray(rawPaths) || rawPaths.length === 0) {
    throw new Error("no candidate paths were provided");
  }

  const seen = new Set();
  const candidates = [];
  for (let i = 0; i < rawPaths.length; i++) {
    const validated = validateRoundCandidatePath(rawPaths[i], repoDir, `entry #${i + 1}`);
    if (seen.has(validated.path)) continue;
    seen.add(validated.path);
    candidates.push(validated);
  }
  candidates.sort((a, b) => a.path.localeCompare(b.path));

  const { summary, cited, uncited } = runCitationScan({
    repoDir,
    normalizedScopes,
    candidates,
    getPatterns: (candidate) => [
      citationPattern(candidate.matchToken),
      siblingCitationPattern(candidate.matchToken),
    ].filter(Boolean),
    getAncestorDirs: (candidate) => ancestorRoundDirsForPath(candidate.matchToken),
    buildEntry: (candidate, counts, dirCitations) => ({
      path: candidate.path,
      matchToken: candidate.matchToken,
      totalFiles: counts.totalFiles,
      totalMatches: counts.totalMatches,
      byScope: counts.byScope,
      dirCitations,
    }),
  });

  return {
    mode: "paths-file",
    scopes: normalizedScopes,
    summary,
    cited,
    uncited,
  };
}

function formatScopeCounts(byScope) {
  return Object.entries(byScope)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([scope, counts]) => `${scope}=${counts.files}f/${counts.matches}m`)
    .join(", ");
}

function formatCitationDetails(item) {
  const parts = [];
  if (item.totalFiles > 0) {
    parts.push(`${item.totalFiles} files, ${item.totalMatches} matches: ${formatScopeCounts(item.byScope)}`);
  }
  for (const dirCitation of item.dirCitations) {
    parts.push(
      `dir:${dirCitation.dir} (${dirCitation.totalFiles} files, ${dirCitation.totalMatches} matches: ${formatScopeCounts(dirCitation.byScope)})`,
    );
  }
  return parts.join("; ");
}

export function parseArgs(argv) {
  const options = {
    repoDir: REPO_ROOT,
    pathsFile: null,
    jsonKey: null,
    mode: "summary",
    check: false,
    help: false,
  };
  let explicitMode = false;
  const setMode = (nextMode) => {
    if (explicitMode && options.mode !== nextMode) {
      throw new Error(`conflicting output flags: --${options.mode} and --${nextMode}`);
    }
    options.mode = nextMode;
    explicitMode = true;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      options.help = true;
      return options;
    }
    if (arg === "--repo") {
      const next = argv[++i];
      if (!next || next.startsWith("-")) {
        throw new Error("--repo requires a directory path");
      }
      options.repoDir = resolve(next);
    } else if (arg === "--paths-file") {
      const next = argv[++i];
      if (!next || next.startsWith("-")) {
        throw new Error("--paths-file requires a file path");
      }
      options.pathsFile = resolve(next);
    } else if (arg === "--json-key") {
      const next = argv[++i];
      if (!next || next.startsWith("-")) {
        throw new Error("--json-key requires a dot-separated key path");
      }
      options.jsonKey = next;
    } else if (arg === "--uncited") {
      setMode("uncited");
    } else if (arg === "--cited") {
      setMode("cited");
    } else if (arg === "--json") {
      setMode("json");
    } else if (arg === "--check") {
      options.check = true;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (options.jsonKey && !options.pathsFile) {
    throw new Error("--json-key requires --paths-file");
  }
  return options;
}

function main(argv) {
  const options = parseArgs(argv);
  if (options.help) {
    console.log(USAGE);
    return;
  }

  const report = options.pathsFile
    ? scanRoundPaths({
        repoDir: options.repoDir,
        pathsFile: options.pathsFile,
        jsonKey: options.jsonKey ?? undefined,
      })
    : scanGoldenRoundJson({ repoDir: options.repoDir });

  if (options.mode === "json") {
    console.log(JSON.stringify(report, null, 2));
  } else if (options.mode === "uncited") {
    for (const item of report.uncited) console.log(item.path);
  } else if (options.mode === "cited") {
    for (const item of report.cited) {
      console.log(`${item.path}\t${formatCitationDetails(item)}`);
    }
  } else {
    const { total, cited, citedDirect, citedDirectoryOnly, uncited } = report.summary;
    const label = options.pathsFile ? "Round candidate files" : "Golden-round JSON files";
    console.log(
      `${label}: ${total} total, ${cited} cited (${citedDirect} direct, ${citedDirectoryOnly} directory-only), ${uncited} uncited`,
    );
    console.log(`Scopes searched: ${report.scopes.join(", ")}`);
    if (report.cited.length > 0) {
      console.log("\nCited (keep):");
      for (const item of report.cited) {
        console.log(`  ${item.path}  (${formatCitationDetails(item)})`);
      }
    }
    if (report.uncited.length > 0) {
      console.log("\nUncited (flush candidates):");
      for (const item of report.uncited) {
        console.log(`  ${item.path}`);
      }
    }
  }

  if (options.check && report.summary.uncited > 0) {
    process.exitCode = 1;
  }
}

function isMainModule() {
  if (!process.argv[1]) return false;
  return tryRealpath(process.argv[1]) === tryRealpath(fileURLToPath(import.meta.url));
}

if (isMainModule()) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`find-uncited-golden-round-json failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
