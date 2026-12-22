#!/usr/bin/env node
// check-skills-drift.mjs — detection-only upstream drift check for ecosystem-skills/.
// Usage: node scripts/check-skills-drift.mjs [--json]
//
// Never auto-syncs: mirrored skills are prompt input.
// Source drift needs a reviewed re-pin (ecosystem-skills/update.sh).
// Keyless (optional GITHUB_TOKEN / GH_TOKEN for rate limits; reads .env + process.env).
//
// Checks:
// - GitHub sources: latest commit at pinned path vs MANIFEST.json SHA, plus unclassified
//   upstream skill dirs for `mode: "pick"` sources (must be pinned or in groups.json).
//   A drifted source's note names the mirrored skills whose files differ between the
//   pinned commit and the ref (GitHub compare, so by ancestry and not by commit date).
//
// Exit codes (consumed by .github/workflows/refresh.yml):
//   0 = clean, 1 = drift, 2 = error (error beats drift).

import { readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchJson, parseEnvFile } from "./lib/shared.mjs";
import { readSourceDefinitions, sourceDefinition } from "./lib/skill-source-definitions.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const JSON_MODE = process.argv.includes("--json");

const ENV = { ...parseEnvFile(join(ROOT, ".env")), ...process.env };

function githubHeaders() {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "stellar-raven-codemode-skills-drift-check",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const token = ENV.GITHUB_TOKEN || ENV.GH_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function latestCommit(owner, repo, ref, path) {
  const params = new URLSearchParams({ sha: ref, per_page: "1" });
  if (path) params.set("path", path);
  const label = `github ${owner}/${repo}${path ? `/${path}` : ""}@${ref}`;
  const commits = await fetchJson(
    `https://api.github.com/repos/${owner}/${repo}/commits?${params}`,
    { headers: githubHeaders(), label },
  );
  const head = Array.isArray(commits) ? commits[0] : undefined;
  if (!head?.sha) throw new Error(`${label}: no commits returned`);
  return { sha: head.sha, date: head.commit?.committer?.date ?? null };
}

const short = (sha) => (sha ? String(sha).slice(0, 12) : "?");

// GitHub lists at most this many changed files for a whole comparison.
const COMPARE_FILE_CAP = 300;

/**
 * Paths that differ between the pinned commit and the source ref. Commit dates cannot answer
 * this: a commit authored before the pin and merged after it changes the ref without a later
 * date. `per_page=1` trims the commit list only; the file list always comes with the first page.
 */
async function changedPathsSincePin(source) {
  const label = `github ${source.owner}/${source.repo} compare ${short(source.commit)}...${source.ref}`;
  const comparison = await fetchJson(
    `https://api.github.com/repos/${source.owner}/${source.repo}/compare/${source.commit}...${encodeURI(source.ref)}?per_page=1`,
    { headers: githubHeaders(), label },
  );
  if (!Array.isArray(comparison?.files) || !Number.isInteger(comparison.behind_by)) {
    throw new Error(`${label}: response has no files array or behind_by count`);
  }
  return {
    // A rename out of a skill dir changes that skill, so the old path counts too.
    paths: comparison.files.flatMap((file) => [file.filename, file.previous_filename].filter(Boolean)),
    capped: comparison.files.length >= COMPARE_FILE_CAP,
    // The comparison starts at the merge base. If the pin is not an ancestor of the ref
    // (rewritten history), changes that dropped pinned content are not in the file list.
    pinIsAncestor: comparison.behind_by === 0,
  };
}

/** The skill-dirs parent as a GitHub API path — "" for `path: "."` (dirs at the repo root). */
const dirPrefix = (source) => (source.path === "." ? "" : source.path);

/**
 * Upstream skill directories for `mode: "pick"` sources that are neither pinned nor listed in
 * `groups.json` `unpinnedUpstream`. Runs on every check so newly published siblings fail drift
 * until explicitly pinned or excluded.
 */
async function unclassifiedSkillDirs(source, unpinnedUpstream, definition) {
  if (definition.mode !== "pick") return [];
  const pinned = new Set((source.skills ?? []).map((skill) => skill.name));
  const excluded = new Set(Object.keys(unpinnedUpstream[source.id] ?? {}));
  const parent = dirPrefix(source);
  const tree = await fetchJson(
    `https://api.github.com/repos/${source.owner}/${source.repo}/contents${parent ? `/${parent}` : ""}?ref=${encodeURIComponent(source.ref)}`,
    { headers: githubHeaders(), label: `github ${source.owner}/${source.repo}${parent ? `/${parent}` : ""} contents` },
  );
  if (!Array.isArray(tree)) throw new Error(`github ${source.id}: contents response has no directory array`);
  return tree
    .filter((entry) => entry.type === "dir" && !pinned.has(entry.name) && !excluded.has(entry.name))
    .map((entry) => entry.name)
    .sort();
}

async function checkGithubSource(source, unpinnedUpstream, definition) {
  const [latest, unclassified] = await Promise.all([
    latestCommit(source.owner, source.repo, source.ref, dirPrefix(source)),
    unclassifiedSkillDirs(source, unpinnedUpstream, definition),
  ]);

  // Unclassified siblings are drift even when the commit SHA matches.
  const unclassifiedNote = unclassified.length
    ? `upstream skill dir(s) neither pinned nor excluded: ${unclassified.join(", ")} — ` +
      `add their picks to ecosystem-skills/sources.json, or record why not under ` +
      `unpinnedUpstream["${source.id}"] in ecosystem-skills/groups.json`
    : null;

  if (latest.sha === source.commit) {
    return unclassifiedNote
      ? {
          id: source.id,
          status: "DRIFT",
          pinned: short(source.commit),
          upstream: short(latest.sha),
          note: unclassifiedNote,
        }
      : { id: source.id, status: "ok", pinned: short(source.commit), upstream: short(latest.sha) };
  }

  let note = `pinned ${source.commit_date ?? "?"} → upstream ${latest.date ?? "?"}`;
  if (unclassifiedNote) note += `; ${unclassifiedNote}`;
  // Best-effort annotation for subdir sources: one compare call, whatever the skill count.
  if (source.path) {
    try {
      const { paths, capped, pinIsAncestor } = await changedPathsSincePin(source);
      const parent = dirPrefix(source);
      const affected = (source.skills ?? [])
        .map((skill) => skill.name)
        .filter((name) => paths.some((path) => path.startsWith(`${parent ? `${parent}/` : ""}${name}/`)));
      if (!pinIsAncestor) {
        note += `; pinned commit is not in the history of ${source.ref} — review every mirrored skill`;
      } else if (capped) {
        note +=
          `; GitHub listed only the first ${COMPARE_FILE_CAP} changed files — review every mirrored skill` +
          (affected.length ? ` (touched at least: ${affected.join(", ")})` : "");
      } else {
        note += affected.length
          ? `; mirrored skills touched: ${affected.join(", ")}`
          : `; no mirrored skill dir changed since pin (change is elsewhere under ${source.path}/ — re-pin still required)`;
      }
    } catch (err) {
      // the drift verdict above stands on its own
      note += `; annotation unavailable: ${err.message}`;
    }
  }
  return {
    id: source.id,
    status: "DRIFT",
    pinned: short(source.commit),
    upstream: short(latest.sha),
    note,
  };
}

async function checkSource(source, unpinnedUpstream, definitions) {
  if (source.type === "github") return checkGithubSource(source, unpinnedUpstream, sourceDefinition(source, definitions));
  // "lumenloop-archive" (the credentialed partner source) is deliberately NOT
  // supported anymore — its reappearance in MANIFEST.json should fail here.
  throw new Error(`unknown source type "${source.type}" — teach scripts/check-skills-drift.mjs about it`);
}

async function main() {
  const manifest = JSON.parse(readFileSync(join(ROOT, "ecosystem-skills/MANIFEST.json"), "utf8"));
  const definitions = readSourceDefinitions(join(ROOT, "ecosystem-skills/sources.json"));
  // Committed decisions about upstream skills we deliberately do not pin.
  const { unpinnedUpstream = {} } = JSON.parse(
    readFileSync(join(ROOT, "ecosystem-skills/groups.json"), "utf8"),
  );

  // Independent source checks run in parallel; each settles into a per-source
  // result object, and the combined list is sorted by source id so output is
  // deterministic regardless of completion order.
  const checks = manifest.sources.map((source) => ({
    id: source.id,
    run: () => checkSource(source, unpinnedUpstream, definitions),
  }));
  const settled = await Promise.allSettled(checks.map((check) => check.run()));
  const results = settled
    .map((outcome, i) =>
      outcome.status === "fulfilled"
        ? outcome.value
        : {
            id: checks[i].id,
            status: "error",
            pinned: "?",
            upstream: "?",
            note: outcome.reason?.message ?? String(outcome.reason),
          },
    )
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const drifted = results.filter((r) => r.status === "DRIFT");
  const errored = results.filter((r) => r.status === "error");

  if (JSON_MODE) {
    console.log(JSON.stringify({ checkedAt: new Date().toISOString(), drift: drifted.length > 0, results }, null, 2));
  } else {
    const rows = [["source", "pinned", "upstream", "status"], ...results.map((r) => [r.id, r.pinned, r.upstream, r.status])];
    const widths = rows[0].map((_, i) => Math.max(...rows.map((row) => String(row[i]).length)));
    for (const row of rows) {
      console.log(row.map((cell, i) => String(cell).padEnd(widths[i])).join("  "));
    }
    for (const r of results) {
      if (r.note) console.log(`\n${r.id} [${r.status}]: ${r.note}`);
    }
  }

  if (errored.length) {
    console.error(`\ncheck-skills-drift: ${errored.length} source(s) could not be checked — failing closed.`);
  }
  if (drifted.length) {
    console.error(`\ncheck-skills-drift: ${drifted.length} source(s) changed from the pinned manifest.`);
    console.error(
      "Source remediation: run ecosystem-skills/update.sh locally. Review the skill diffs, re-pin, and commit.\n" +
      "Change picks in ecosystem-skills/sources.json. Record exclusions in ecosystem-skills/groups.json.",
    );
    console.error("Never auto-sync from CI.");
  }
  // Three-way contract (see header): error beats drift beats clean.
  process.exit(errored.length ? 2 : drifted.length ? 1 : 0);
}

// realpath: on macOS tmpdir() is /var, a symlink to /private/var.
function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMainModule()) {
  main().catch((err) => {
    console.error(`check-skills-drift failed: ${err.message}`);
    process.exit(2); // check error, not drift — see the exit-code contract above
  });
}
