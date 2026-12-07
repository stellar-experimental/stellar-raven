#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const git = (...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 128 * 1024 * 1024 });

function isForbiddenPath(file) {
  return (
    file === "usage/report-site/public/launch-data.json" ||
    file.startsWith("usage/report-site/evidence/") ||
    /^research\/audits\/.*usage.*\.(json|csv|md)$/.test(file)
  );
}

function isForbiddenUsageJson(file, content) {
  try {
    const data = JSON.parse(content);
    const snapshot = data.generatedAt && data.toolWindows && data.months;
    const audit = data.kind === "independent-audit-counts" || data.gatewayMetadata || data.independentAudit;
    const exportData =
      data.generatedAt &&
      Array.isArray(data.results) &&
      data.results.some((row) => row.response?.result?.viewer?.accounts);
    const synthetic = file.startsWith("usage/report-site/test/") && data.synthetic === true;
    return Boolean((snapshot || audit || exportData) && !synthetic);
  } catch {
    /* Credential scanning covers malformed and non-JSON content. */
    return false;
  }
}

/**
 * Batch-read staged blobs in one `git cat-file --batch` call instead of spawning
 * one `git show :<path>` subprocess per JSON file.
 */
function readStagedJsonBlobs(entries) {
  if (entries.length === 0) return [];
  const input = entries.map((e) => e.oid).join("\n") + "\n";
  const out = execFileSync("git", ["cat-file", "--batch"], {
    cwd: root,
    input,
    maxBuffer: 256 * 1024 * 1024
  });
  const contents = [];
  let offset = 0;
  for (const entry of entries) {
    const nl = out.indexOf(10, offset);
    if (nl < 0) throw new Error(`unexpected EOF from git cat-file --batch for ${entry.file}`);
    const header = out.subarray(offset, nl).toString("utf8");
    offset = nl + 1;
    if (header.endsWith(" missing")) {
      throw new Error(`staged blob ${entry.oid} missing for ${entry.file}`);
    }
    const parts = header.split(" ");
    const size = Number(parts[2]);
    if (!Number.isInteger(size) || size < 0) {
      throw new Error(`invalid git cat-file header "${header}" for ${entry.file}`);
    }
    contents.push({ file: entry.file, content: out.subarray(offset, offset + size).toString("utf8") });
    offset += size + 1; // trailing LF after each object body
  }
  return contents;
}

const staged = process.argv.includes("--staged");
const failures = [];

if (staged) {
  // Parse raw `git ls-files -s -z` bytes: `<mode> <oid> <stage>\t<raw-path>\0`.
  // Key by raw path bytes (hex) so distinct non-UTF-8 paths can never collide.
  const rawBuf = execFileSync("git", ["ls-files", "-s", "-z"], {
    cwd: root,
    maxBuffer: 128 * 1024 * 1024
  });
  const jsonByRawPath = new Map();
  let start = 0;
  while (start < rawBuf.length) {
    let end = rawBuf.indexOf(0, start);
    if (end < 0) end = rawBuf.length;
    if (end > start) {
      const rec = rawBuf.subarray(start, end);
      const tab = rec.indexOf(9);
      if (tab >= 0) {
        const [mode, oid, stageStr] = rec.subarray(0, tab).toString("utf8").split(" ");
        const pathBuf = rec.subarray(tab + 1);
        const rawKey = pathBuf.toString("hex");
        const file = pathBuf.toString("utf8");
        if (isForbiddenPath(file)) failures.push(file);
        if (pathBuf.length >= 5 && pathBuf.subarray(pathBuf.length - 5).toString("ascii") === ".json" && mode !== "160000") {
          const stage = Number(stageStr);
          const prev = jsonByRawPath.get(rawKey);
          if (!prev || stage === 0 || (prev.stage !== 0 && stage === 2)) {
            jsonByRawPath.set(rawKey, { file, oid, stage });
          }
        }
      }
    }
    start = end + 1;
  }
  for (const { file, content } of readStagedJsonBlobs([...jsonByRawPath.values()])) {
    if (isForbiddenUsageJson(file, content)) failures.push(file);
  }
} else {
  const files = git("ls-files", "-z").split("\0").filter(Boolean);
  for (const file of files) {
    if (isForbiddenPath(file)) failures.push(file);
    if (!file.endsWith(".json")) continue;
    let content;
    try {
      content = readFileSync(resolve(root, file), "utf8");
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    if (isForbiddenUsageJson(file, content)) failures.push(file);
  }
}

if (failures.length) {
  console.error("Private usage data must not be tracked: " + [...new Set(failures)].join(", "));
  process.exitCode = 1;
} else {
  console.log("Private usage file boundary passed. Review prose and new data formats separately.");
}
