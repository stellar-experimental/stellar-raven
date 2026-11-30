/**
 * Host-side argument normalization BEFORE schema validation.
 * Cross-parameter aliases are keyed by exact operation id; same-parameter comma lists,
 * canonical integer-string coercion for numeric parameters, and exact-origin/leading-slash
 * normalization for `^/`-patterned `siteOrigin` paths are derived from the manifest and
 * pinned by test. Never bypasses validation.
 */
import type { CatalogEntry } from "../catalog/types.ts";

export type ArgumentAlias = {
  /** `kind` names the one normalization this table supports. */
  kind: "comma-list";
  /** The scalar parameter the caller used. */
  from: string;
  /** The array parameter the upstream reads the comma-joined scalar as. */
  to: string;
};

export const ARGUMENT_ALIASES: Readonly<Record<string, readonly ArgumentAlias[]>> = Object.freeze({
  "scout.searchResearch": [{ kind: "comma-list", from: "source", to: "sources" }]
});

const CANONICAL_INT_RE = /^-?(0|[1-9]\d{0,14})$/;
const SCHEME_PREFIX_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//;
const UNSAFE_PATH_CHARS_RE = /[\\\u0000-\u001f\u007f]/;
const ENCODED_UNSAFE_PATH_RE = /%(?:25)*(?:0[0-9a-f]|1[0-9a-f]|7f|2f|5c)/i;
const ENCODED_DOT_SEGMENT_RE = /^(?:\.|%(?:25)*2e){1,2}$/i;

type SchemaProperty = {
  type?: string;
  description?: string;
  pattern?: string;
};

/**
 * Return the arguments with documented aliases and manifest-derived normalizations
 * applied. Non-object input passes through untouched so the validator reports it.
 * When no argument changes, the original `args` object reference is returned.
 */
export function applyArgumentAliases(entry: CatalogEntry, args: unknown): unknown {
  if (args === null || typeof args !== "object" || Array.isArray(args)) return args;
  let out = args as Record<string, unknown>;
  for (const alias of ARGUMENT_ALIASES[entry.id] ?? []) {
    const value = out[alias.from];
    if (typeof value !== "string" || !value.includes(",") || out[alias.to] !== undefined) continue;
    const list = commaList(value);
    if (list.length === 0) continue;
    const { [alias.from]: _dropped, ...rest } = out;
    out = { ...rest, [alias.to]: list };
  }
  const properties = entry.inputSchema?.properties as Record<string, SchemaProperty> | undefined;
  const rawSiteOrigin = (entry.transport as { siteOrigin?: unknown } | null)?.siteOrigin;
  const siteOrigin = typeof rawSiteOrigin === "string" ? rawSiteOrigin.replace(/\/+$/, "") : "";
  for (const [name, parameter] of Object.entries(properties ?? {})) {
    const value = out[name];
    if (typeof value !== "string") continue;
    if (parameter.type === "array" && /\bcomma[- ](?:separated|separable)\b/i.test(parameter.description ?? "")) {
      const list = commaList(value);
      if (list.length > 0) out = { ...out, [name]: list };
    } else if ((parameter.type === "number" || parameter.type === "integer") && CANONICAL_INT_RE.test(value)) {
      out = { ...out, [name]: Number(value) };
    } else if (
      parameter.type === "string" &&
      siteOrigin.length > 0 &&
      typeof parameter.pattern === "string" &&
      parameter.pattern.startsWith("^/")
    ) {
      const normalized = normalizeOriginPath(value, siteOrigin, parameter.pattern);
      if (normalized !== undefined) out = { ...out, [name]: normalized };
    }
  }
  return out;
}

function hasDotSegment(pathname: string): boolean {
  return pathname
    .split("/")
    .some((segment) => segment === "." || segment === ".." || ENCODED_DOT_SEGMENT_RE.test(segment));
}

function canonicalizePathname(pathname: string): string {
  // Mirror stellar-docs normalizePagePath (single case-sensitive strip of trailing
  // slashes and .md/.mdx), plus trim any trailing slash exposed when a terminal
  // segment was only `.md`/`.mdx`.
  return pathname
    .replace(/\/+$/, "")
    .replace(/\.mdx?$/, "")
    .replace(/\/+$/, "");
}

function decodeSafePercentRuns(value: string): string {
  return value.replace(/(?:%[0-9a-fA-F]{2})+/g, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run.replace(/%[0-7][0-9a-fA-F]/g, (ascii) =>
        String.fromCharCode(Number.parseInt(ascii.slice(1), 16))
      );
    }
  });
}

function decodePathnamePasses(pathname: string): string[] {
  const first = decodeURIComponent(pathname);
  if (!/%25/i.test(pathname) || !/%[0-9a-fA-F]{2}/.test(first)) return [first];
  const second = decodeSafePercentRuns(first);
  return second === first ? [first] : [first, second];
}

function isSafePathname(pathname: string, regex: RegExp): boolean {
  if (!pathname.startsWith("/")) return false;
  if (UNSAFE_PATH_CHARS_RE.test(pathname) || ENCODED_UNSAFE_PATH_RE.test(pathname) || hasDotSegment(pathname)) {
    return false;
  }
  return regex.test(pathname);
}

function isSafeResolvedPathname(pathname: string, regex: RegExp, checkCanonical: boolean): boolean {
  if (!isSafePathname(pathname, regex)) return false;
  for (const decoded of decodePathnamePasses(pathname)) {
    if (!isSafePathname(decoded, regex)) return false;
    if (checkCanonical) {
      const canonicalDecoded = canonicalizePathname(decoded);
      if (!isSafePathname(canonicalDecoded, regex)) return false;
    }
  }
  return true;
}

function normalizeOriginPath(value: string, siteOrigin: string, pattern: string): string | undefined {
  let candidate: string | undefined;
  if (value.startsWith(`${siteOrigin}/`)) {
    candidate = value.slice(siteOrigin.length);
  } else if (!value.startsWith("/") && !SCHEME_PREFIX_RE.test(value)) {
    candidate = `/${value}`;
  }
  if (candidate === undefined || UNSAFE_PATH_CHARS_RE.test(candidate)) return undefined;
  const rawPathname = candidate.split(/[?#]/, 1)[0] ?? "";
  if (ENCODED_UNSAFE_PATH_RE.test(rawPathname) || hasDotSegment(rawPathname)) return undefined;
  try {
    const regex = new RegExp(pattern);
    if (!regex.test(candidate)) return undefined;
    const expectedOrigin = new URL(siteOrigin).origin;
    const parsed = new URL(candidate, expectedOrigin);
    if (parsed.origin !== expectedOrigin) return undefined;
    if (!isSafeResolvedPathname(parsed.pathname, regex, true)) return undefined;

    const canonicalPath = canonicalizePathname(parsed.pathname);
    if (!isSafePathname(canonicalPath, regex)) return undefined;
    const canonicalResolved = new URL(canonicalPath, expectedOrigin);
    if (canonicalResolved.origin !== expectedOrigin) return undefined;
    if (!isSafeResolvedPathname(canonicalResolved.pathname, regex, false)) return undefined;

    return candidate;
  } catch {
    return undefined;
  }
}

function commaList(value: string): string[] {
  return value.split(",").map((part) => part.trim()).filter((part) => part.length > 0);
}
