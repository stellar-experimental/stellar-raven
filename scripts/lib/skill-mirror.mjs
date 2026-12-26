/**
 * Build-time access to pinned ecosystem skills (`ecosystem-skills/MANIFEST.json`).
 * Resolves immutable raw URLs and fetches/caches bodies under `ecosystem-skills/.cache/`,
 * verifying git blob SHAs against the manifest so every builder reads the same bytes
 * `src/skills/source.ts` serves at runtime. Hash mismatches fail the build.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Gitignored working cache — content-addressed by the pinned blob hash, so
 *  entries for old pins are simply never read again. */
const CACHE_DIR = join(ROOT, "ecosystem-skills", ".cache");

const RAW_BASE = "https://raw.githubusercontent.com";

/**
 * Shape failures for one pinned source in MANIFEST.json, without any I/O.
 * check-mirrors.mjs reports them; a source with any failure is unusable.
 */
export function pinnedSourceFailures(source) {
  const failures = [];
  const label = `ecosystem-skills source "${source?.id}"`;
  // A pin is only usable if it names an immutable commit: everything
  // downstream (transport URLs, integrity checks) is derived from it.
  if (!/^[0-9a-f]{40}$/.test(source?.commit ?? "")) {
    failures.push(`${label} has no full commit SHA (got "${source?.commit}")`);
  }
  const skills = Array.isArray(source?.skills) ? source.skills : [];
  if (skills.length === 0) failures.push(`${label} pins no skills`);
  for (const skill of skills) {
    const id = `${source.id}/${skill?.name}`;
    const files = Array.isArray(skill?.files) ? skill.files : [];
    // Every served skill is entered through its SKILL.md; without one the
    // catalog has no body to read.
    if (!files.some((file) => file?.path === "SKILL.md")) {
      failures.push(`ecosystem-skills manifest lists ${id} without a SKILL.md file`);
    }
    for (const file of files) {
      // The blob sha IS the integrity contract with upstream — a file
      // without one could be fetched but never verified.
      if (!/^[0-9a-f]{40}$/.test(file?.sha ?? "")) {
        failures.push(`ecosystem-skills manifest lists ${id}/${file?.path} without a git blob sha`);
      }
    }
  }
  // Upstream license/notice names are recorded as provenance (nothing is
  // redistributed) — THIRD-PARTY-NOTICES.md maps each source to its license,
  // so a source with none recorded means the map cannot be verified.
  if ((source?.license_files ?? []).length === 0) {
    failures.push(
      `${label} records no upstream LICENSE/NOTICE — ` +
        `every source must carry its license provenance (see THIRD-PARTY-NOTICES.md)`,
    );
  }
  return failures;
}

/**
 * Upstream path of one mirrored file, reconstructing the layout
 * ecosystem-skills/update.sh pinned: sources with a `path` hold one directory
 * per skill under it; a source with `path: "."` holds its skill directories at
 * the repo root; a source with an empty `path` is a single skill at the repo
 * root, whose file paths are already repo-relative.
 */
export function upstreamPath(source, skillName, filePath) {
  if (source.path === ".") return `${skillName}/${filePath}`;
  return source.path ? `${source.path}/${skillName}/${filePath}` : filePath;
}

/** Immutable raw URL for one mirrored file — the catalog transport `url`. */
export function skillFileUrl(source, skillName, filePath) {
  return `${RAW_BASE}/${source.owner}/${source.repo}/${source.commit}/${upstreamPath(source, skillName, filePath)}`;
}

/** SHA-256 over raw bytes — the SECURITY digest the runtime verifies. git's
 *  SHA-1 has practical chosen-prefix collisions, so it stays provenance-only. */
export function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

/** git blob hash of a buffer — the id MANIFEST.json records per file. */
export function gitBlobSha(buffer) {
  return createHash("sha1")
    .update(`blob ${buffer.length}\0`)
    .update(buffer)
    .digest("hex");
}

/**
 * Every pinned file is requested at once, and GitHub answers such a burst with 503 or 429 at
 * times. Retries wait longer each time, with jitter, so they do not land in the same throttle.
 * A stated Retry-After is honored up to a minute, and each attempt has a deadline that covers the
 * body, so five attempts end within six minutes and a CI job can still report the failure.
 */
async function fetchWithRetry(url, attempts = 5) {
  let lastError;
  let wait = 0;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (attempt > 1) await delay(wait);
    wait = 500 * 2 ** (attempt - 1) * (1 + Math.random());
    try {
      const res = await fetch(url, { headers: { accept: "text/plain" }, signal: AbortSignal.timeout(20_000) });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      lastError = new Error(`HTTP ${res.status}`);
      if (res.status < 500 && res.status !== 429) break; // an immutable URL that 404s will keep 404ing
      const retryAfter = Number(res.headers.get("retry-after"));
      if (retryAfter > 0) wait = Math.max(wait, Math.min(retryAfter, 60) * 1000);
    } catch (e) {
      lastError = e;
    }
  }
  throw new Error(`could not fetch ${url}: ${lastError?.message ?? lastError}`);
}

/**
 * Text of one pinned file: cache hit if its bytes still hash to the pin,
 * otherwise fetched and verified. Returns raw text — callers apply the
 * exposure scrub themselves (the same one src/skills/source.ts applies at
 * read time), because some callers need the pre-scrub bytes for hashing.
 */
export async function readSkillFile(source, skillName, file, options) {
  return (await readSkillFileWithDigest(source, skillName, file, options)).text;
}

/**
 * Text plus SHA-256 for runtime verification.
 * Pass `{ noCache: true }` for availability checks that must prove upstream still resolves.
 */
export async function readSkillFileWithDigest(source, skillName, file, { noCache = false } = {}) {
  const cachePath = join(CACHE_DIR, file.sha);
  if (!noCache && existsSync(cachePath)) {
    const cached = readFileSync(cachePath);
    if (gitBlobSha(cached) === file.sha) {
      return { text: cached.toString("utf8"), sha256: sha256(cached) };
    }
  }
  const url = skillFileUrl(source, skillName, file.path);
  const bytes = await fetchWithRetry(url);
  const actual = gitBlobSha(bytes);
  if (actual !== file.sha) {
    throw new Error(
      `integrity check failed for ${url}: expected git blob ${file.sha}, got ${actual}. ` +
        `ecosystem-skills/MANIFEST.json disagrees with upstream — re-pin with ecosystem-skills/update.sh ` +
        `and review the skill diff (skills are prompt input).`
    );
  }
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(cachePath, bytes);
  return { text: bytes.toString("utf8"), sha256: sha256(bytes) };
}

/**
 * Every pinned file of every skill, fetched (or cache-read) once and returned as
 * `"<source id>/<skill>/<file path>" -> { text, sha256 }`.
 * Builders take this map and stay synchronous below it.
 */
export async function loadSkillTexts(manifest) {
  const jobs = [];
  for (const source of manifest.sources) {
    for (const skill of source.skills) {
      for (const file of skill.files ?? []) {
        if (!file.path.endsWith(".md")) continue;
        jobs.push(
          readSkillFileWithDigest(source, skill.name, file).then((loaded) => [
            `${source.id}/${skill.name}/${file.path}`,
            loaded
          ])
        );
      }
    }
  }
  return new Map(await Promise.all(jobs));
}
