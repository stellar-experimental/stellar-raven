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
import { extractLumenloopNotice, normalizeLumenloopOutput } from "./lumenloop-shape.ts";

const SERVICE = "lumenloop";
const DEFAULT_LUMENLOOP_BASE = "https://api.lumenloop.com";
export const ALLOWED_LUMENLOOP_BASES = new Set([
  "https://api.lumenloop.com",
  "https://api.lumenloop.dev"
]);
const TIMEOUT_HINT =
  "The call timed out. Do not retry it in this script. Report this source as unavailable, not as missing data.";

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
  meta?: { untrusted?: unknown };
};

function machineLabel(value: unknown): value is string {
  return typeof value === "string" && value.length <= 64 && /^[A-Za-z][A-Za-z0-9_-]*$/u.test(value);
}

function untrustedPaths(paths: unknown): readonly string[] {
  if (paths === undefined) return [];
  // Never keep a partial list. A lost or unrecognizable label covers the whole payload.
  if (!Array.isArray(paths)) return ["."];
  const pathPattern = /^(?:\.(?:[A-Za-z0-9_*-]+)(?:\[(?:\d+|\*)?\])*)+$/u;
  return paths.every((path) =>
    typeof path === "string" && path.length <= 128 && (path === "." || pathPattern.test(path))
  ) ? paths : ["."];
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
      return errResult({
        service: SERVICE,
        kind: "error",
        message: `lumenloop tool call failed (HTTP ${res.status})`,
        status: res.status,
        ...(machineLabel(code) ? { code } : {}),
        ...(machineLabel(reason) ? { reason } : {}),
        ...(retry === "never" || retry === "after_fix" || retry === "later" ? { retry } : {}),
        ...retryDelay(res, retryAfter),
        ...(typeof field === "string" && field.length <= 128 && /^[A-Za-z_][A-Za-z0-9_.[\]-]*$/u.test(field) ? { field } : {})
      });
    }

    return {
      ok: true,
      data: normalizeLumenloopOutput(entry.id, body.data),
      [lumenloopObservation]: {
        untrustedPaths: untrustedPaths(body.meta?.untrusted),
        wordsOnlyFallback: extractLumenloopNotice(body.data)?.code === "words_only"
      }
    };
  } catch (e) {
    return signal.aborted ? timeoutResult() : caughtResult(SERVICE, e);
  }
}
