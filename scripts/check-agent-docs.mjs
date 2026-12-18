#!/usr/bin/env node
/**
 * Lint for agent-facing docs and project skills (AGENTS.md "Hard rules": skills are timeless).
 *
 * - checkSkillHygiene: `.claude/skills` symlink, SKILL.md frontmatter, and no dated state in skill
 *   text (finding IDs, case IDs, PR/issue numbers, code line numbers, bare ISO dates).
 * - checkDocLinksAndScripts: relative Markdown links and local heading fragments resolve across
 *   living docs, nested `docs/`, skills, and `.agents/TODO.md`; `npm run <script>` names exist in
 *   package.json; no private machine paths (`.agents/TODO.md` exempts only `~/backups/`).
 *
 * Each check returns findings `{ file, line, rule, message }`; the CLI prints them and exits 1.
 */
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SKILLS_DIR = ".agents/skills";
const SKILLS_LINK = ".claude/skills";
const SKILLS_LINK_TARGET = "../.agents/skills";
const MAX_DESCRIPTION = 1024;

const TODO = ".agents/TODO.md";
const DOC_FILES = [
  TODO,
  "AGENTS.md",
  "README.md",
  "CONTRIBUTING.md",
  "SECURITY.md",
  "ARCHITECTURE.md",
  "THIRD-PARTY-NOTICES.md",
  "research/decisions/README.md",
  "ecosystem-skills/README.md",
  "plugins/openai/README.md",
  "improvements/README.md",
  "usage/README.md",
  "eval/EVALS.md",
  "eval/qa/README.md",
  ".agents/README.md",
  ".agents/model-roster.md"
];

const TIMELESS_RULES = [
  ["finding-id", /\b(?:ll|sls|sd|sk|cs|wai)-\d{3}\b/g, "improvements finding ID"],
  ["case-id", /\bq-[a-z0-9-]+/g, "golden case ID"],
  ["pr-ref", /(?:^|[\s(])#\d{3,}\b/g, "PR or issue number"],
  ["line-ref", /\b(?:src|scripts|eval|test|usage)\/[\w./-]+\.(?:ts|mts|js|mjs):\d+\b/g, "code line-number reference"]
];
const ISO_DATE = /\b20\d{2}-\d{2}-\d{2}\b/g;
// Spans where a date is a stable name, not dated state: research/ paths, and protocol or schema
// version examples.
const DATED_PATH = /[\w./-]*\bresearch\/[\w./%-]*/g;
const VERSION_EXAMPLE_LINE = /protocolVersion|["'`]?\$?schema["'`]?\s*[:=]/;

const PRIVATE_BACKUP_PATH = /~\/backups\//;
const PRIVATE_PATHS = [/\/Users\//, /\/home\/tyler\//, PRIVATE_BACKUP_PATH];
// Gitignored output folders a doc may name as a link target before they exist.
const IGNORED_SEGMENTS = new Set(["tmp", "results", "node_modules", "dist", ".wrangler"]);

function finding(file, line, rule, message) {
  return { file, line, rule, message };
}

function lineAt(text, index) {
  let line = 1;
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

function walkMarkdown(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkMarkdown(full));
    else if (entry.isFile() && entry.name.endsWith(".md")) out.push(full);
  }
  return out;
}

function skillDirectories(rootDir) {
  const dir = path.join(rootDir, SKILLS_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

/** Top-level `key: value` pairs, with folded (`>`) and literal (`|`) block scalars and quotes. */
export function parseFrontmatter(text) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return null;
  const fields = {};
  const lines = match[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const pair = lines[i].match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!pair) continue;
    let value = pair[2].trim();
    if (/^[>|][+-]?$/.test(value)) {
      const block = [];
      while (i + 1 < lines.length && (/^\s/.test(lines[i + 1]) || lines[i + 1] === "")) block.push(lines[++i].trim());
      value = block.join(value.startsWith(">") ? " " : "\n").trim();
    } else if (/^(["']).*\1$/.test(value)) {
      value = value.slice(1, -1);
    }
    fields[pair[1]] = value;
  }
  return fields;
}

/** Reject unquoted YAML plain scalars containing `: ` (nested mapping syntax error in strict YAML). */
function frontmatterSyntaxFindings(rel, text) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return [];
  const findings = [];
  const lines = match[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const pair = lines[i].match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!pair) continue;
    const raw = pair[2].trim();
    if (!raw || /^[>|][+-]?$/.test(raw) || /^(["']).*\1$/.test(raw)) continue;
    if (/(?::\s|:$)/.test(raw)) {
      findings.push(
        finding(rel, i + 2, "skill-frontmatter", `${pair[1]} has unquoted YAML colon; quote or fold the value`)
      );
    }
  }
  return findings;
}

// Require a matching closing fence (same char, at least as long); CommonMark forbids backticks in backtick info strings.
const FENCED_CODE = /^ {0,3}(`{3,})[^\n`]*\r?\n[\s\S]*?^ {0,3}\1`*[ \t]*\r?$|^ {0,3}(~{3,})[^\n]*\r?\n[\s\S]*?^ {0,3}\2~*[ \t]*\r?$/gm;

/** Replace fenced blocks and inline code with spaces, keeping offsets and line numbers. */
function maskCode(text) {
  const blank = (span) => span.replace(/[^\n]/g, " ");
  return text
    .replace(FENCED_CODE, blank)
    .replace(/`[^`\n]*`/g, blank);
}

/** Code spans and fenced blocks only, as `{ text, index }`. */
function codeSpans(text) {
  const spans = [];
  for (const match of text.matchAll(FENCED_CODE)) spans.push({ text: match[0], index: match.index });
  const fenceless = text.replace(FENCED_CODE, (span) => span.replace(/[^\n]/g, " "));
  for (const match of fenceless.matchAll(/`[^`\n]*`/g)) spans.push({ text: match[0], index: match.index });
  return spans;
}

function timelessFindings(rel, text) {
  const findings = [];
  for (const [rule, pattern, label] of TIMELESS_RULES) {
    for (const match of text.matchAll(pattern)) {
      findings.push(finding(rel, lineAt(text, match.index), rule, `${label} '${match[0].trim()}' in skill text; skills are timeless`));
    }
  }
  const lines = text.split("\n");
  let offset = 0;
  for (const line of lines) {
    if (!VERSION_EXAMPLE_LINE.test(line)) {
      const masked = line.replace(DATED_PATH, (span) => " ".repeat(span.length));
      for (const match of masked.matchAll(ISO_DATE)) {
        findings.push(finding(rel, lineAt(text, offset + match.index), "iso-date", `dated state '${match[0]}' in skill text; link the research/ record instead`));
      }
    }
    offset += line.length + 1;
  }
  return findings;
}

export function checkSkillHygiene(rootDir) {
  const skills = skillDirectories(rootDir);
  if (skills.length === 0) return [];
  const findings = [];

  const link = path.join(rootDir, SKILLS_LINK);
  let linkStat;
  try { linkStat = lstatSync(link); } catch { /* reported below */ }
  if (!linkStat?.isSymbolicLink()) {
    findings.push(finding(SKILLS_LINK, 0, "skills-link", `must be a symlink to ${SKILLS_LINK_TARGET}`));
  } else if (readlinkSync(link) !== SKILLS_LINK_TARGET) {
    findings.push(finding(SKILLS_LINK, 0, "skills-link", `points to '${readlinkSync(link)}', expected ${SKILLS_LINK_TARGET}`));
  }

  for (const name of skills) {
    const rel = `${SKILLS_DIR}/${name}/SKILL.md`;
    const file = path.join(rootDir, rel);
    if (!existsSync(file)) {
      findings.push(finding(rel, 0, "skill-frontmatter", "skill directory has no SKILL.md"));
      continue;
    }
    const rawSkill = readFileSync(file, "utf8");
    const fields = parseFrontmatter(rawSkill);
    if (!fields) {
      findings.push(finding(rel, 1, "skill-frontmatter", "missing YAML frontmatter"));
      continue;
    }
    findings.push(...frontmatterSyntaxFindings(rel, rawSkill));
    if (fields.name !== name) {
      findings.push(finding(rel, 1, "skill-frontmatter", `name '${fields.name ?? ""}' must equal the directory name '${name}'`));
    }
    const description = fields.description ?? "";
    if (!description) findings.push(finding(rel, 1, "skill-frontmatter", "description must be non-empty"));
    else if (description.length > MAX_DESCRIPTION) {
      findings.push(finding(rel, 1, "skill-frontmatter", `description is ${description.length} characters; the limit is ${MAX_DESCRIPTION}`));
    }
  }

  for (const file of walkMarkdown(path.join(rootDir, SKILLS_DIR))) {
    const rel = path.relative(rootDir, file).split(path.sep).join("/");
    findings.push(...timelessFindings(rel, readFileSync(file, "utf8")));
  }
  return findings;
}

/** The default agent-facing doc set, skipping files that do not exist. */
export function agentDocFiles(rootDir) {
  const files = [
    ...DOC_FILES,
    ...walkMarkdown(path.join(rootDir, "docs")),
    ...walkMarkdown(path.join(rootDir, SKILLS_DIR))
  ].map((file) => (path.isAbsolute(file) ? path.relative(rootDir, file).split(path.sep).join("/") : file));
  return files.filter((file) => existsSync(path.join(rootDir, file)));
}

function linkTargets(text) {
  const masked = maskCode(text);
  const targets = [];
  // Inline links and images: [text](target "title") or [text](<target>).
  for (const match of masked.matchAll(/!?\[[^\]\n]*\]\(\s*(<[^>\n]*>|[^)\s]+)(?:\s+["'(][^)\n]*)?\)/g)) {
    targets.push({ target: match[1].replace(/^<|>$/g, ""), index: match.index });
  }
  // Reference definitions: [label]: target
  for (const match of masked.matchAll(/^ {0,3}\[[^\]\n]+\]:\s*(<[^>\n]*>|\S+)/gm)) {
    targets.push({ target: match[1].replace(/^<|>$/g, ""), index: match.index });
  }
  return targets;
}

function ignoredTarget(repoRelative) {
  return repoRelative.split("/").some((segment) => IGNORED_SEGMENTS.has(segment));
}

function decodeTarget(value) {
  try { return decodeURIComponent(value); } catch { return value; }
}

/** Remove HTML comments linearly without single-pass regex sanitization issues. */
function stripHtmlComments(text) {
  let out = "";
  let pos = 0;
  while (pos < text.length) {
    const start = text.indexOf("<!--", pos);
    if (start === -1) {
      out += text.slice(pos);
      break;
    }
    out += text.slice(pos, start);
    const end = text.indexOf("-->", start + 4);
    if (end === -1) break;
    pos = end + 3;
  }
  return out;
}

/** GitHub-style IDs for ATX/Setext headings and HTML id/name anchors. Preserve inline code text and repeated spaces. */
function headingSlugs(text) {
  const ids = new Set();
  const stripped = stripHtmlComments(text.replace(FENCED_CODE, "\n"));
  for (const match of stripped.matchAll(/<[a-z][^>]*\b(?:id|name)=["']([^"']+)["']/gi)) {
    ids.add(match[1]);
  }
  const lines = stripped.split(/\r?\n/);
  for (const [i, rawLine] of lines.entries()) {
    const line = rawLine.replace(/^(?: {0,3}>[ \t]?)+/, "").replace(/^ {0,3}(?:[-*+]|\d+[.)])[ \t]+/, "");
    const atx = line.match(/^ {0,3}#{1,6}[ \t]+(.+)/);
    if (!atx && !/^ {0,3}(?:=+|-+)\s*$/.test(lines[i + 1])) continue;
    const heading = atx ? atx[1].replace(/\s+#+\s*$/, "") : rawLine;
    const base = heading.trim().toLowerCase()
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      // Keep code and emphasis contents. Tags and these punctuation entities contribute no slug text.
      .replace(/`([^`]+)`|\b(_{1,2})(.+?)\2\b|<\/?[a-z][^>]*>|&(?:amp|lt|gt|quot|apos);/g, "$1$3")
      .replace(/[^\p{L}\p{M}\p{N}_ -]/gu, "")
      .replaceAll(" ", "-");
    let id = base;
    for (let n = 1; ids.has(id); n++) id = `${base}-${n}`;
    ids.add(id);
  }
  return ids;
}

export function checkDocLinksAndScripts(rootDir, files = agentDocFiles(rootDir)) {
  const root = realpathSync(rootDir) + path.sep;
  const headings = new Map();
  const findings = [];
  let scripts = {};
  try {
    scripts = JSON.parse(readFileSync(path.join(rootDir, "package.json"), "utf8")).scripts ?? {};
  } catch {
    findings.push(finding("package.json", 0, "npm-script", "package.json is missing or invalid"));
  }

  for (const rel of files) {
    const file = path.join(rootDir, rel);
    if (!existsSync(file)) continue;
    const text = readFileSync(file, "utf8");

    for (const { target, index } of linkTargets(text)) {
      if (!target || target.startsWith("//") || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
      const [href, fragment] = target.split("#", 2);
      const clean = decodeTarget(href.split("?")[0]);
      const resolved = !clean ? file : clean.startsWith("/")
        ? path.join(rootDir, clean)
        : path.resolve(path.dirname(file), clean);
      const repoRelative = path.relative(rootDir, resolved).split(path.sep).join("/");
      if (ignoredTarget(repoRelative)) continue;
      if (!existsSync(resolved)) {
        findings.push(finding(rel, lineAt(text, index), "broken-link", `link target '${target}' does not exist`));
      } else if (fragment && /\.md$/i.test(resolved) && statSync(resolved).isFile()) {
        const id = decodeTarget(fragment);
        if (id === "top" || /^L\d+(?:-L\d+)?$/i.test(id) || !realpathSync(resolved).startsWith(root)) continue;
        if (!headings.has(resolved)) headings.set(resolved, headingSlugs(readFileSync(resolved, "utf8")));
        if (!headings.get(resolved).has(id)) {
          findings.push(finding(rel, lineAt(text, index), "broken-link", `no matching heading for '${target}'`));
        }
      }
    }

    for (const span of codeSpans(text)) {
      for (const match of span.text.matchAll(/\bnpm run ([A-Za-z0-9][\w:.-]*)/g)) {
        const name = match[1].replace(/[.:]+$/, "");
        if (!Object.hasOwn(scripts, name)) {
          findings.push(finding(rel, lineAt(text, span.index + match.index), "npm-script", `'npm run ${name}' is not a package.json script`));
        }
      }
    }

    // The working queue intentionally names local ~/backups/ split and bundle paths.
    const privatePatterns = rel === TODO ? PRIVATE_PATHS.filter((p) => p !== PRIVATE_BACKUP_PATH) : PRIVATE_PATHS;
    const lines = text.split("\n");
    lines.forEach((line, i) => {
      for (const pattern of privatePatterns) {
        if (pattern.test(line)) findings.push(finding(rel, i + 1, "private-path", `private machine path matching ${pattern.source.replace(/\\/g, "")}`));
      }
    });
  }
  return findings;
}

export function checkAgentDocs(rootDir) {
  return [...checkSkillHygiene(rootDir), ...checkDocLinksAndScripts(rootDir)];
}

function main() {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  if (!statSync(rootDir).isDirectory()) throw new Error(`not a directory: ${rootDir}`);
  const findings = checkAgentDocs(rootDir);
  for (const item of findings) console.error(`${item.file}:${item.line}: [${item.rule}] ${item.message}`);
  if (findings.length) {
    console.error(`docs lint failed (${findings.length})`);
    process.exitCode = 1;
  } else {
    console.log("docs lint ok");
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
