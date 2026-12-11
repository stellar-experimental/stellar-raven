/** Host-side authenticated reads of the public Lumenloop capability plane. */
import type { CatalogEntry } from "../catalog/types.ts";
import {
  errResult,
  lumenloopObservation,
  caughtResult,
  OPERATION_BUDGET_MS,
  type AdapterEnv,
  type AdapterResult,
  type FetchLike
} from "./types.ts";
import { extractLumenloopNoticeCode, normalizeLumenloopOutput } from "./lumenloop-shape.ts";

const SERVICE = "lumenloop";
const DEFAULT_LUMENLOOP_BASE = "https://api.lumenloop.com";
export const ALLOWED_LUMENLOOP_BASES = new Set([
  "https://api.lumenloop.com",
  "https://api.lumenloop.dev"
]);
const TIMEOUT_HINT =
  "The call timed out. Do not retry it in this script. Report this source as unavailable, not as missing data.";
const MAX_DID_YOU_MEAN = 3;
// Raw intake cap before host exposure + schema validation caps surviving suggestions at 3.
const MAX_RAW_ERROR_NEXT = 16;
const MAX_ERROR_NEXT_ARGS_CHARS = 512;
const RESERVED_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function resolveLumenloopBase(envBase: string | undefined): string | null {
  if (envBase === undefined || envBase === "") {
    return DEFAULT_LUMENLOOP_BASE;
  }
  if (typeof envBase !== "string") return null;
  const trimmed = envBase.trim();
  if (trimmed === "") return null;
  const normalized = trimmed.endsWith("/") ? trimmed.slice(0, -1) : trimmed;
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return null;
  }
  if (parsed.origin !== normalized || !ALLOWED_LUMENLOOP_BASES.has(parsed.origin)) {
    return null;
  }
  return parsed.origin;
}

export function resolveLumenloopUrl(base: string, path: string): string | null {
  if (!path.startsWith("/v1/") || path.startsWith("//")) return null;
  let parsed: URL;
  try {
    parsed = new URL(path, base);
  } catch {
    return null;
  }
  if (
    parsed.origin !== base ||
    parsed.pathname !== path ||
    parsed.search !== "" ||
    parsed.hash !== "" ||
    parsed.username !== "" ||
    parsed.password !== ""
  ) {
    return null;
  }
  return parsed.href;
}

function timeoutResult(): AdapterResult {
  return errResult({
    service: SERVICE,
    kind: "error",
    message: `${SERVICE} timed out after ${OPERATION_BUDGET_MS / 1000} s`,
    hint: TIMEOUT_HINT
  });
}

type LumenloopEnvelope = {
  success?: unknown;
  data?: unknown;
  code?: unknown;
  reason?: unknown;
  retry?: unknown;
  retryAfter?: unknown;
  field?: unknown;
  didYouMean?: unknown;
  meta?: { untrusted?: unknown };
};

function machineLabel(value: unknown): value is string {
  return typeof value === "string" && value.length <= 64 && /^[A-Za-z][A-Za-z0-9_-]*$/u.test(value);
}

function boundedDidYouMean(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!machineLabel(item) || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
    if (out.length >= MAX_DID_YOU_MEAN) break;
  }
  return out;
}

function hasReservedObjectKey(value: unknown, depth = 0): boolean {
  if (depth > 16) return true;
  if (value === null || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some((item) => hasReservedObjectKey(item, depth + 1));
  for (const key of Object.keys(value)) {
    if (RESERVED_OBJECT_KEYS.has(key)) return true;
    if (hasReservedObjectKey((value as Record<string, unknown>)[key], depth + 1)) return true;
  }
  return false;
}

function boundedErrorNext(data: unknown): Array<{ tool: string; args: Record<string, unknown> }> {
  if (data === null || typeof data !== "object" || Array.isArray(data)) return [];
  const next = (data as { next?: unknown }).next;
  if (!Array.isArray(next)) return [];
  const out: Array<{ tool: string; args: Record<string, unknown> }> = [];
  for (const item of next) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) continue;
    const { tool, args } = item as { tool?: unknown; args?: unknown };
    if (!machineLabel(tool)) continue;
    if (args === null || typeof args !== "object" || Array.isArray(args)) continue;
    if (hasReservedObjectKey(args)) continue;
    let serialized: string;
    try {
      serialized = JSON.stringify(args);
    } catch {
      continue;
    }
    if (serialized.length > MAX_ERROR_NEXT_ARGS_CHARS) continue;
    out.push({ tool, args: JSON.parse(serialized) as Record<string, unknown> });
    if (out.length >= MAX_RAW_ERROR_NEXT) break;
  }
  return out;
}

function hasUntrustedData(paths: unknown): boolean {
  return paths !== undefined && (!Array.isArray(paths) || paths.length > 0);
}

function retryDelay(res: Response, bodyDelay?: unknown): { retryAfter?: number } {
  let delay = bodyDelay;
  if (delay === undefined && res.status === 429) {
    const header = res.headers.get("Retry-After");
    if (header !== null && /^\d+$/u.test(header)) delay = Number(header);
  }
  return typeof delay === "number" && Number.isSafeInteger(delay) && delay >= 0 ? { retryAfter: delay } : {};
}

export async function callLumenloop(
  entry: CatalogEntry,
  args: Record<string, unknown>,
  env: AdapterEnv,
  fetchImpl: FetchLike = fetch
): Promise<AdapterResult> {
  const transport = entry.transport;
  if (!transport || transport.type !== "http" || !transport.path) {
    return errResult({
      service: SERVICE,
      kind: "error",
      message: `catalog entry ${entry.id} has no http transport — cannot call it`
    });
  }
  const base = resolveLumenloopBase(env.LUMENLOOP_API_BASE);
  if (!base) {
    return errResult({
      service: SERVICE,
      kind: "error",
      message: "LUMENLOOP_API_BASE is not an approved Lumenloop origin"
    });
  }
  const url = resolveLumenloopUrl(base, transport.path);
  if (!url) {
    return errResult({
      service: SERVICE,
      kind: "error",
      message: `catalog entry ${entry.id} has an invalid lumenloop transport path`
    });
  }
  const key = env.LUMENLOOP_API_KEY;
  if (!key) {
    return errResult({
      service: SERVICE,
      kind: "error",
      message: "LUMENLOOP_API_KEY is not configured on the host — lumenloop calls are unavailable"
    });
  }

  const signal = AbortSignal.timeout(OPERATION_BUDGET_MS);
  try {
    const res = await fetchImpl(url, {
      method: transport.method ?? "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(args),
      redirect: "manual",
      signal
    });

    if ((res.type as string) === "opaqueredirect" || (res.status >= 300 && res.status < 400)) {
      return errResult({
        service: SERVICE,
        kind: "error",
        message: `lumenloop returned unexpected redirect (HTTP ${res.status})`,
        status: res.status
      });
    }

    if (res.status === 202) {
      return errResult({
        service: SERVICE,
        kind: "error",
        message: "lumenloop returned an asynchronous response to a public read",
        status: res.status
      });
    }

    let body: LumenloopEnvelope | null;
    try {
      body = (await res.json()) as LumenloopEnvelope;
    } catch {
      // A body read cut off by the budget rejects here; it is a timeout, not a non-JSON answer.
      if (signal.aborted) return timeoutResult();
      return errResult({
        service: SERVICE,
        kind: "error",
        message: `lumenloop returned non-JSON (HTTP ${res.status})`,
        status: res.status,
        ...retryDelay(res)
      });
    }

    if (!res.ok || body?.success !== true || body.data == null) {
      const { code, reason, retry, retryAfter, field } = body ?? {};
      const didYouMean = boundedDidYouMean(body?.didYouMean);
      const next = boundedErrorNext(body?.data);
      const metaUntrusted = hasUntrustedData(body?.meta?.untrusted);
      const hasUntrustedErrorFields = didYouMean.length > 0 || next.length > 0;
      return {
        ok: false,
        error: {
          service: SERVICE,
          kind: "error",
          message: `lumenloop tool call failed (HTTP ${res.status})`,
          status: res.status,
          ...(machineLabel(code) ? { code } : {}),
          ...(machineLabel(reason) ? { reason } : {}),
          ...(retry === "never" || retry === "after_fix" || retry === "later" ? { retry } : {}),
          ...retryDelay(res, retryAfter),
          ...(typeof field === "string" && field.length <= 128 && /^[A-Za-z_][A-Za-z0-9_.[\]-]*$/u.test(field) ? { field } : {}),
          ...(didYouMean.length > 0 ? { didYouMean } : {}),
          ...(next.length > 0 ? { next } : {})
        },
        ...(hasUntrustedErrorFields || metaUntrusted
          ? { [lumenloopObservation]: { untrustedData: true, ...(metaUntrusted ? { metaUntrusted: true } : {}) } }
          : {})
      };
    }

    return {
      ok: true,
      data: normalizeLumenloopOutput(entry.id, body.data),
      [lumenloopObservation]: {
        ...(hasUntrustedData(body.meta?.untrusted) ? { untrustedData: true } : {}),
        wordsOnlyFallback: extractLumenloopNoticeCode(body.data) === "words_only"
      }
    };
  } catch (e) {
    return signal.aborted ? timeoutResult() : caughtResult(SERVICE, e);
  }
}
