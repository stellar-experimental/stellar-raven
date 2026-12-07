#!/usr/bin/env node
/**
 * Require a new entry in `ecosystem-skills/PIN-REVIEW.md` whenever a skill source's
 * served selection or provenance moves (id, owner, repo, path, commit, skill names, or
 * file paths/blob SHAs). Digests the canonical selection rather than checking commit SHAs
 * alone so same-commit retargeting or reverts require a fresh review.
 *
 * Usage:
 *   node scripts/check-pin-review.mjs [--base <ref>]   (default origin/main)
 *   node scripts/check-pin-review.mjs --digests        print current digests
 *
 * Exits 1 on unrecorded changes; exits 0 when the base ref is unreachable.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const baseIdx = process.argv.indexOf("--base");
const EXPLICIT_BASE = baseIdx >= 0;
if (EXPLICIT_BASE && (!process.argv[baseIdx + 1] || process.argv[baseIdx + 1].startsWith("--"))) {
  console.error("pin-review FAILED: --base requires a git ref.");
  process.exit(1);
}
const BASE = EXPLICIT_BASE ? process.argv[baseIdx + 1] : "origin/main";

/** Every field that decides which bytes this source serves, and from where, in a stable order. */
const project = (source) => ({
  id: source.id,
  owner: source.owner,
  repo: source.repo,
  path: source.path,
  commit: source.commit,
  skills: [...(source.skills ?? [])]
    .map((skill) => ({
      name: skill.name,
      files: [...(skill.files ?? [])]
        .map((file) => ({ path: file.path, sha: file.sha }))
        .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
});

const digest = (source) =>
  createHash("sha256").update(JSON.stringify(project(source))).digest("hex").slice(0, 12);

/** source id -> { commit, digest } */
const pinsOf = (json) =>
  new Map(
    JSON.parse(json).sources.map((source) => [source.id, { commit: source.commit, digest: digest(source) }]),
  );

const manifestPath = join(ROOT, "ecosystem-skills/MANIFEST.json");
const nowPins = pinsOf(readFileSync(manifestPath, "utf8"));

if (process.argv.includes("--digests")) {
  for (const [id, pin] of nowPins) console.log(`${id} ${pin.commit.slice(0, 12)} sel:${pin.digest}`);
  process.exit(0);
}

const hasBaseRef = () => {
  try {
    execFileSync("git", ["rev-parse", "--verify", "--quiet", `${BASE}^{commit}`], {
      cwd: ROOT,
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
};

const showAtBase = (path) =>
  execFileSync("git", ["show", `${BASE}:${path}`], {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });

if (!hasBaseRef()) {
  if (EXPLICIT_BASE) {
    console.error(`pin-review FAILED: explicit --base ref "${BASE}" could not be resolved.`);
    process.exit(1);
  }
  console.log(`pin-review: base ref ${BASE} unavailable — nothing to compare, skipping.`);
  process.exit(0);
}

let basePins;
let baseLedger;
try {
  basePins = pinsOf(showAtBase("ecosystem-skills/MANIFEST.json"));
} catch (err) {
  if (!EXPLICIT_BASE) {
    // Allow bootstrap if base commit predates MANIFEST.json entirely, fail on malformed JSON.
    try {
      showAtBase("ecosystem-skills/MANIFEST.json");
    } catch {
      console.log(`pin-review: ecosystem-skills/MANIFEST.json absent at ${BASE} — nothing to compare, skipping.`);
      process.exit(0);
    }
  }
  console.error(`pin-review FAILED: could not load ecosystem-skills/MANIFEST.json at ${BASE}: ${err?.message ?? err}`);
  process.exit(1);
}
try {
  baseLedger = showAtBase("ecosystem-skills/PIN-REVIEW.md");
} catch (err) {
  console.error(`pin-review FAILED: could not load ecosystem-skills/PIN-REVIEW.md at ${BASE}: ${err?.message ?? err}`);
  process.exit(1);
}

const ledger = readFileSync(join(ROOT, "ecosystem-skills/PIN-REVIEW.md"), "utf8");

// Require a NEW ledger line matching the token (multiset line diff against baseLedger)
// so a genuinely re-reviewed rollback A -> B -> A passes with a new dated line while
// repeating a token inside existing prose or replaying an existing line still fails.
function addedLines(baseText, currentText) {
  const baseCounts = new Map();
  for (const line of baseText.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    baseCounts.set(t, (baseCounts.get(t) ?? 0) + 1);
  }
  const added = [];
  for (const line of currentText.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    const prev = baseCounts.get(t) ?? 0;
    if (prev > 0) baseCounts.set(t, prev - 1);
    else added.push(t);
  }
  return added;
}

const newLedgerLines = addedLines(baseLedger, ledger);
const newlyAttested = (digest) => {
  const re = new RegExp(`sel:\`?${digest}\\b`);
  return newLedgerLines.some((line) => re.test(line));
};

// Union of base and current ids so deleting a source also requires attestation.
const allIds = [...new Set([...basePins.keys(), ...nowPins.keys()])].sort();
const moved = allIds
  .map((id) => ({ id, from: basePins.get(id), to: nowPins.get(id) }))
  .filter(({ from, to }) => from?.digest !== to?.digest);

if (moved.length === 0) {
  console.log("pin-review: no skill pin or file selection moved.");
  process.exit(0);
}

// A removal has no new selection to digest, so it is attested by name instead:
// a new ledger line naming `removed: <id>` must be added in this diff.
const removalAttested = (id) => {
  const re = new RegExp(`removed:\\s*\`?${id}\\b`);
  return newLedgerLines.some((line) => re.test(line));
};

const token = ({ id, to }) => (to ? `${to.commit.slice(0, 12)} sel:${to.digest}` : `removed: ${id}`);
const ok = (change) => (change.to ? newlyAttested(change.to.digest) : removalAttested(change.id));

const unrecorded = moved.filter((change) => !ok(change));
for (const change of moved) {
  const { id, from, to } = change;
  const before = from ? `${from.commit.slice(0, 12)} sel:${from.digest}` : "(new source)";
  const after = to ? `${to.commit.slice(0, 12)} sel:${to.digest}` : "(source removed)";
  console.log(`pin-review: ${id} ${before} -> ${after}` + (ok(change) ? "  [recorded]" : "  [MISSING FROM LEDGER]"));
}
if (unrecorded.length > 0) {
  console.error(
    `\npin-review FAILED: ${unrecorded.length} source selection change(s) with no NEW entry in ` +
      `ecosystem-skills/PIN-REVIEW.md.\n` +
      `Skill bodies are prompt input: run ./ecosystem-skills/update.sh, READ the body diff it ` +
      `prints (or re-print it with scripts/diff-pins.mjs), then add a ledger entry in the same ` +
      `commit naming:\n` +
      unrecorded.map((change) => `  ${change.id} ${token(change)}`).join("\n") +
      `\n\nAn entry that already existed at ${BASE} does not count — reverting to a previously ` +
      `reviewed selection is still a decision to serve those bytes again today.`,
  );
  process.exit(1);
}
console.log(`pin-review: ${moved.length} selection change(s), all recorded.`);
