/**
 * Exact-ID reads over pinned ecosystem skills (`codemode.skill.read`; see `ARCHITECTURE.md` and `ecosystem-skills/README.md`).
 * Fetches verified, scrubbed Markdown via `source.ts`, addresses `##` sections or `file:<relpath>`
 * companions, refuses uncataloged headings on section reads, and fails whole reads on heading/catalog drift.
 */
import type { Catalog, CatalogEntry } from "../catalog/types.ts";
import { lastIdSegment } from "../catalog/id.ts";
import { DEFAULT_MAX_TOKENS, CHARS_PER_TOKEN } from "../policy/truncate.ts";
import { SKILL_READ_DEADLINE_MS, type SkillPin, type SkillSource } from "./source.ts";

export type SkillSection = {
  section: string;
  content: string;
  /** Exact pinned upstream URL for this section's content. */
  url: string;
};

type SkillReadData = {
  id: string;
  /** Pinned upstream URL for the skill's main SKILL.md file. Section reads
   *  also report exact per-section provenance in each SkillSection.url. */
  url: string;
  /**
   * Advisory size warning, never a withholding: attached (uniformly on
   * whole, section, and file: reads) when the returned content is large
   * enough that RETURNING it whole from a sandbox script would be
   * truncated at the model boundary. The content itself is still fully
   * present for in-sandbox use.
   */
  notice?: string;
  /**
   * Section keys readable on this skill (## slugs + file:<path> keys) —
   * same membership as search hits' availableSections (search.ts
   * sectionKeysOf).
   */
  availableSections: string[];
};

export type SkillReadResult =
  | {
      ok: true;
      data: SkillReadData & (
        | {
            /** Full SKILL.md body, as fetched, including upstream frontmatter. */
            content: string;
            sections?: never;
          }
        | { sections: SkillSection[]; content?: never }
      );
    }
  | { ok: false; error: { service: "skills"; kind: "error"; message: string } };

/**
 * Advisory threshold in raw estimated tokens. Kept below `DEFAULT_MAX_TOKENS` (6000)
 * because JSON serialization inflates raw chars by escaping newlines and quotes.
 */
const NOTICE_THRESHOLD_TOKENS = 5000;

/** Advisory size notice for large reads; undefined when under threshold. */
function sizeNotice(id: string, chars: number): string | undefined {
  const estTokens = Math.ceil(chars / CHARS_PER_TOKEN);
  if (estTokens <= NOTICE_THRESHOLD_TOKENS) return undefined;
  return `this read of ${id} is ~${estTokens} tokens. The content is included in full for in-sandbox use (grep, slice, aggregate freely), but RETURNING it whole from your script will be truncated at the ~${DEFAULT_MAX_TOKENS}-token model boundary. To return skill material, request specific sections (keys in data.availableSections) or return in-script aggregates instead.`;
}

/** Collapse markdown links/emphasis/backticks — matches scripts/lib/skill-markdown.mjs. */
function plainText(markdown: string): string {
  return markdown
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Same slugify as scripts/lib/skill-markdown.mjs — section ids must line up. */
function slugify(text: string): string {
  return (
    plainText(text)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "section"
  );
}

/** Heading -> section slug, matching build-catalog.mjs (`slugify(plainText(raw))`). */
function headingSlug(heading: string): string {
  return slugify(plainText(heading));
}

/** Strip YAML frontmatter using the exact delimiter rule in scripts/lib/skill-markdown.mjs. */
function stripFrontmatter(content: string): string {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  return match ? content.slice(match[0].length) : content;
}

function err(message: string): SkillReadResult {
  return { ok: false, error: { service: "skills", kind: "error", message } };
}

/** Two-row Levenshtein — inputs are catalog ids (tens of chars, ~dozens of candidates). */
function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (next[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    prev = next;
  }
  return prev[b.length] ?? 0;
}

/** Suggest the nearest readable skill id on an exact-match miss (never resolves). */
function nearestSkillId(catalog: Catalog, name: string): string | undefined {
  const candidates = catalog.entries.filter(
    (e) => e.kind === "skill" && e.transport?.type === "file"
  );
  // Compare names without the `stellar-` prefix, so a pre-v2.0.0 id such as
  // `skills.stellar-dev.assets` and a bare `stellar-assets` both get a suggestion.
  const bareName = (id: string) => lastIdSegment(id).replace(/^stellar-/, "");
  const wanted = bareName(name);
  const terminal = candidates.filter((e) => bareName(e.id) === wanted);
  if (terminal.length === 1 && terminal[0]) return terminal[0].id;
  let best: CatalogEntry | undefined;
  let bestD = Infinity;
  for (const e of candidates) {
    const d = editDistance(name, e.id);
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best && bestD <= Math.max(3, Math.floor(name.length / 4)) ? best.id : undefined;
}

/** Split a frontmatter-stripped SKILL.md body into `##` sections keyed by slug. */
function sectionize(body: string): Map<string, string> {
  const out = new Map<string, string>();
  const lines = body.split("\n");
  let current: { slugBase: string; start: number } | null = null;
  const flush = (endLine: number) => {
    if (!current) return;
    let slug = current.slugBase;
    for (let n = 2; out.has(slug); n++) slug = `${current.slugBase}-${n}`;
    out.set(slug, lines.slice(current.start, endLine).join("\n").trim());
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.startsWith("## ")) continue;
    flush(i);
    // Match build-catalog.mjs: apply plainText before slugify so nested markdown normalizes identically.
    current = { slugBase: headingSlug(line.slice(3)), start: i };
  }
  flush(lines.length);
  return out;
}

/** All section entries (`id#…`) belonging to a skill id, from the catalog. */
function sectionEntriesOf(catalog: Catalog, skillId: string): CatalogEntry[] {
  return catalog.entries.filter(
    (e) => e.kind === "skill-section" && e.id.startsWith(`${skillId}#`)
  );
}

function resolveSkillEntry(catalog: Catalog, name: string): CatalogEntry | SkillReadResult {
  const direct = catalog.entries.find((e) => e.id === name);
  if (direct) return direct;
  const nearest = nearestSkillId(catalog, name);
  return err(
    `unknown skill "${name}" — names are exact catalog ids (e.g. "skills.stellar-dev.stellar-smart-contracts"); discover them with codemode.search or the search tool (kind: "skill")${nearest ? `. Did you mean "${nearest}"?` : ""}`
  );
}

/** The pinned upstream location of a catalog entry's bytes, or undefined when
 *  the entry has no readable body (a shape the builders never emit). */
function fileRef(entry: CatalogEntry | undefined): SkillPin | undefined {
  const transport = entry?.transport;
  if (transport?.type !== "file") return undefined;
  const { url, sha, sha256 } = transport;
  return url !== undefined && sha !== undefined && sha256 !== undefined
    ? { url, sha, sha256 }
    : undefined;
}

/**
 * Bound one file load. A whole read can await the main file before starting
 * concurrent companion loads, so this race is not an aggregate read deadline.
 * In-flight fetches continue after the race and can populate the cache.
 */
function withDeadline<T>(work: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work,
    new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`timed out after ${SKILL_READ_DEADLINE_MS}ms retrieving ${label}`)),
        SKILL_READ_DEADLINE_MS
      );
    })
  ]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

/**
 * Fetch one pinned file, or an error envelope. Every failure mode of live
 * retrieval — transport, integrity, scrub drift-guard — lands here and is
 * reported as an ordinary `skills` error the sandbox can branch on.
 */
async function load(
  source: SkillSource,
  ref: SkillPin,
  id: string
): Promise<{ text: string } | SkillReadResult> {
  try {
    return { text: (await withDeadline(source(ref), id)).text };
  } catch (e) {
    return err(
      `could not retrieve ${id} from its pinned upstream source (${ref.url}): ` +
        `${e instanceof Error ? e.message : String(e)}`
    );
  }
}

export async function readSkill(
  catalog: Catalog,
  source: SkillSource,
  name: unknown,
  opts?: unknown
): Promise<SkillReadResult> {
  if (typeof name !== "string" || name.length === 0) {
    return err("skill name must be a non-empty string (an exact catalog id)");
  }

  // Options are exact-match like ids. Refuse unknown keys instead of turning
  // a misspelled `section` option into an unintended whole read.
  if (opts !== undefined && opts !== null) {
    if (typeof opts !== "object" || Array.isArray(opts)) {
      return err(
        `options must be an object like { sections: ["<key>"] } — got ${Array.isArray(opts) ? "an array" : typeof opts}`
      );
    }
    const unknownKeys = Object.keys(opts).filter((k) => k !== "sections");
    if (unknownKeys.length > 0) {
      return err(
        `unknown option${unknownKeys.length > 1 ? "s" : ""} ${unknownKeys.map((k) => `"${k}"`).join(", ")} — the only option is "sections" (an array of section keys); nothing is silently ignored`
      );
    }
  }
  const optSections =
    opts !== null && typeof opts === "object" ? (opts as { sections?: unknown }).sections : undefined;

  // A section id (`skills.x.y#slug`) reads exactly that section.
  const hashIndex = name.indexOf("#");
  const requestedFromId = hashIndex >= 0 ? [name.slice(hashIndex + 1)] : null;
  const skillId = hashIndex >= 0 ? name.slice(0, hashIndex) : name;

  const resolved = resolveSkillEntry(catalog, skillId);
  if ("ok" in resolved) return resolved; // an error result
  const entry = resolved;

  if (entry.kind !== "skill") {
    return err(`"${entry.id}" is a ${entry.kind}, not a skill — pass the skill id (before the #) plus sections`);
  }
  const sectionEntries = sectionEntriesOf(catalog, entry.id);
  const sectionEntryById = new Map(sectionEntries.map((e) => [e.id, e]));
  if (requestedFromId && !sectionEntryById.has(name)) {
    const validKeys = sectionEntries.map((e) => e.id.slice(entry.id.length + 1));
    return err(
      `unknown section id "${name}" — qualified ids resolve by exact match (available: ${validKeys.join(", ")})`
    );
  }
  const ref = fileRef(entry);
  if (!ref) {
    return err(`${entry.id} has no readable body on this server`);
  }
  const loaded = await load(source, ref, entry.id);
  if ("ok" in loaded) return loaded; // an error result

  // Preserve upstream frontmatter on whole reads because it can contain the
  // license and author, while sectionizing the frontmatter-stripped body to
  // match build-catalog.mjs exactly.
  const body = loaded.text;
  const bySlug = sectionize(stripFrontmatter(body));
  // Fail-closed: a ## slug is advertised (and readable) ONLY when it has a
  // catalog section entry. An un-cataloged slug (section indexing drift) is
  // neither advertised nor served — the builder-invariant test guards against
  // that ever happening for real data.
  const advertisedSlugs = [...bySlug.keys()].filter((slug) =>
    sectionEntryById.has(`${entry.id}#${slug}`)
  );
  const fileKeys = sectionEntries
    .map((e) => e.id.slice(entry.id.length + 1))
    .filter((k) => k.startsWith("file:"));
  const availableSections = [...advertisedSlugs, ...fileKeys];

  if (requestedFromId && optSections !== undefined) {
    return err(
      `"${name}" already names a section — pass sections either in the id (#<slug>) or via { sections }, not both`
    );
  }
  let requested = requestedFromId;
  if (!requested && optSections !== undefined) {
    if (!Array.isArray(optSections) || !optSections.every((s) => typeof s === "string")) {
      return err("sections must be an array of section keys (strings)");
    }
    requested = optSections as string[];
  }

  if (!requested || requested.length === 0) {
    // Fail closed on whole reads and section reads. If the parsed slugs and
    // cataloged slugs disagree, serve nothing and name the drift.
    const uncataloged = [...bySlug.keys()].filter(
      (slug) => !sectionEntryById.has(`${entry.id}#${slug}`)
    );
    if (uncataloged.length > 0) {
      return err(
        `${entry.id} has ${uncataloged.length} section(s) with no catalog entry ` +
          `(${uncataloged.join(", ")}) — not exposed (section indexing drift; rebuild the catalog)`
      );
    }
    // Return the full body — notices are advice, content is never withheld.
    // The ~6k-token cap applies only to what a script RETURNS
    // (run.ts truncateForModel), never to data flowing INTO the sandbox, and
    // scripts legally grep/aggregate full bodies in-sandbox.
    const content = body.trim();
    const notice = sizeNotice(entry.id, content.length);
    return notice
      ? { ok: true, data: { id: entry.id, url: ref.url, content, notice, availableSections } }
      : { ok: true, data: { id: entry.id, url: ref.url, content, availableSections } };
  }

  // Resolve requested companion pins before starting their concurrent loads.
  // Each companion has its own file deadline; invalid pins fail the read.
  const fileWants = requested.filter((w) => w.startsWith("file:"));
  const filePins = new Map<string, SkillPin>();
  for (const want of fileWants) {
    const sectionEntry = sectionEntryById.get(`${entry.id}#${want}`);
    const pin = fileRef(sectionEntry);
    if (!sectionEntry || !pin) {
      return err(`unknown section "${want}" of ${entry.id}. Available: ${availableSections.join(", ")}`);
    }
    filePins.set(want, pin);
  }
  const fileTexts = new Map<string, string>();
  if (filePins.size > 0) {
    const loaded = await Promise.all(
      [...filePins].map(async ([want, pin]) => [want, await load(source, pin, `${entry.id}#${want}`)] as const)
    );
    for (const [want, result] of loaded) {
      if ("ok" in result) return result; // an error result
      fileTexts.set(want, result.text);
    }
  }

  const found: SkillSection[] = [];
  for (const want of requested) {
    if (want.startsWith("file:")) {
      found.push({
        section: want,
        content: fileTexts.get(want)!.trim(),
        url: filePins.get(want)!.url
      });
      continue;
    }
    // ##-heading section: accept the slug (catalog id form) or exact heading text.
    const normalizedSlug = headingSlug(want);
    const slug = bySlug.has(want)
      ? want
      : bySlug.has(normalizedSlug)
        ? normalizedSlug
        : undefined;
    const hit = slug ? bySlug.get(slug) : undefined;
    if (!slug || hit === undefined) {
      return err(`unknown section "${want}" of ${entry.id}. Available: ${availableSections.join(", ")}`);
    }
    // Fail-closed: a ## section present in the body but ABSENT from the catalog
    // (build/read sectioning drift) is not served — default-deny, not
    // default-allow. The builder-invariant test asserts this never occurs.
    if (!sectionEntryById.has(`${entry.id}#${slug}`)) {
      return err(
        `section "${want}" of ${entry.id} has no catalog entry — not exposed (section indexing drift; rebuild the catalog)`
      );
    }
    found.push({ section: want, content: hit, url: ref.url });
  }

  // Same advisory treatment as whole reads: large assembled section/file:
  // content still comes back in full, with a size notice.
  const notice = sizeNotice(
    entry.id,
    found.reduce((n, s) => n + s.content.length, 0)
  );
  return notice
    ? { ok: true, data: { id: entry.id, url: ref.url, sections: found, notice, availableSections } }
    : { ok: true, data: { id: entry.id, url: ref.url, sections: found, availableSections } };
}
