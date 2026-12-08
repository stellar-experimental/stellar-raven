#!/usr/bin/env node
// Validate ecosystem-skills/ pin metadata (manifest completeness, commit/blob SHAs,
// skill_count, group coverage, and INDEX.md presence).
// Offline by default; `--fetch` bypasses ecosystem-skills/.cache to prove every pin still
// resolves upstream and matches its blob SHA.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { pinnedSourceFailures, readSkillFile } from "./lib/skill-mirror.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const pinFailures = [];
const shapeFailures = [];
const fetchFailures = [];

function readJson(path) {
  return JSON.parse(readFileSync(join(ROOT, path), "utf8"));
}

function failShape(message) {
  shapeFailures.push(message);
}

function failPin(message) {
  pinFailures.push(message);
}

function failFetch(message) {
  fetchFailures.push(message);
}

function assertFile(path, message = `${path} is missing`) {
  if (!existsSync(join(ROOT, path))) failShape(message);
}

function collectGroupMembers(groupsPath) {
  const { groups } = readJson(groupsPath);
  const members = [];
  for (const group of groups) {
    for (const member of group.members ?? []) {
      members.push({ member, group: group.id ?? group.title ?? "<unknown>" });
    }
  }
  return members;
}

function checkNoDuplicateMembers(label, members) {
  const seen = new Map();
  for (const { member, group } of members) {
    if (seen.has(member)) {
      failShape(`${label}: ${member} is listed in both ${seen.get(member)} and ${group}`);
    }
    seen.set(member, group);
  }
}

function checkEcosystemSkills() {
  const manifest = readJson("ecosystem-skills/MANIFEST.json");
  if (manifest.status !== "complete") {
    failShape(`ecosystem-skills mirror is ${manifest.status}; expected complete`);
  }

  const skillIds = new Set();
  for (const source of manifest.sources) {
    for (const message of pinnedSourceFailures(source)) {
      // Missing license_files / LICENSE/NOTICE metadata is local provenance shape, not an upstream pin-resolution loss.
      if (/(?:license_files|LICENSE\/NOTICE|license provenance)/i.test(message)) failShape(message);
      else failPin(message);
    }
    for (const skill of Array.isArray(source.skills) ? source.skills : []) {
      skillIds.add(`${source.id}/${skill.name}`);
    }
  }

  if (manifest.skill_count !== skillIds.size) {
    failShape(`ecosystem-skills skill_count is ${manifest.skill_count}, but manifest contains ${skillIds.size} skills`);
  }

  const members = collectGroupMembers("ecosystem-skills/groups.json");
  const memberIds = new Set(members.map(({ member }) => member));
  checkNoDuplicateMembers("ecosystem-skills/groups.json", members);

  for (const { member, group } of members) {
    if (!skillIds.has(member)) {
      failShape(`ecosystem-skills/groups.json lists ${member} in ${group}, but it is not in MANIFEST.json`);
    }
  }

  const uncategorized = [...skillIds].filter((id) => !memberIds.has(id));
  if (uncategorized.length) {
    failShape(`ecosystem-skills has uncategorized skills: ${uncategorized.join(", ")}`);
  }

  assertFile("ecosystem-skills/INDEX.md");
}

/** Fetch every pinned file from upstream (`noCache: true`) and verify its blob SHA. */
async function checkPinsResolve() {
  const manifest = readJson("ecosystem-skills/MANIFEST.json");
  const jobs = [];
  for (const source of manifest.sources) {
    // Skip malformed pins already recorded by checkEcosystemSkills (keeps exit 1, not 2).
    if (pinnedSourceFailures(source).length) continue;
    for (const skill of source.skills) {
      for (const file of skill.files) {
        jobs.push(
          readSkillFile(source, skill.name, file, { noCache: true }).catch((e) =>
            failFetch(`ecosystem-skills pin unusable: ${source.id}/${skill.name}/${file.path} — ${e.message}`),
          ),
        );
      }
    }
  }
  await Promise.all(jobs);
  console.log(`fetched + verified ${jobs.length} pinned skill files (upstream, cache bypassed)`);
}

// Exit codes (consumed by .github/workflows/refresh.yml):
// 0 = valid/resolving, 1 = malformed pin or proven upstream pin loss/hash mismatch (or offline shape error),
// 2 = check/transport error (or non-pin local shape error under --fetch, so refresh.yml never misclassifies it as pin loss).
const fetchMode = process.argv.includes("--fetch");
try {
  checkEcosystemSkills();
  if (fetchMode) await checkPinsResolve();
} catch (err) {
  console.error(`check-mirrors: check could not complete — ${err?.message ?? err}`);
  process.exit(2);
}

const failures = [...pinFailures, ...shapeFailures, ...fetchFailures];
if (failures.length) {
  console.error("mirror checks failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  if (fetchMode) {
    // Only malformed pin coordinates, upstream 4xx (excluding 429), or blob-SHA integrity failures prove pin loss (exit 1).
    // Local shape/provenance errors, cache write errors, or transport/5xx/429 errors report as check errors (exit 2).
    const provenFetchPinLoss = fetchFailures.some(
      (f) => /could not fetch .*: HTTP 4(?!29\b)\d\d\b/.test(f) || /integrity check failed for /.test(f)
    );
    if (pinFailures.length === 0 && !provenFetchPinLoss) {
      console.error(
        "\ncheck-mirrors: no upstream 4xx/hash pin loss was proven — " +
          "reporting as a CHECK ERROR, not a pin loss.",
      );
      process.exit(2);
    }
  }
  process.exit(1);
}

console.log("mirror checks ok");
