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
      out = { ...out, [name]: Number(value) || 0 };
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

function normalizeOriginPath(value: string, siteOrigin: string, pattern: string): string | undefined {
  let candidate: string | undefined;
  if (value.startsWith(`${siteOrigin}/`)) {
    candidate = value.slice(siteOrigin.length);
  } else if (!value.startsWith("/") && !SCHEME_PREFIX_RE.test(value)) {
    candidate = `/${value}`;
  }
  if (candidate === undefined) return undefined;
  try {
    return new RegExp(pattern).test(candidate) ? candidate : undefined;
  } catch {
    return undefined;
  }
}

function commaList(value: string): string[] {
  return value.split(",").map((part) => part.trim()).filter((part) => part.length > 0);
}
