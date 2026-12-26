/**
 * Structured Workers Logs events (`console.log` JSON lines) grouped per invocation.
 * Keep fields flat and small (counts, statuses, catalog ids, durations). Never log
 * secrets, queries, code, results, answers, content-derived hashes, or provider error text.
 * See ALLOWED_EVENT_FIELDS below for telemetry fields and usage/README.md for Tail Worker collection.
 */

import { sha256HexPrefix } from "./auth/crypto.ts";

const searchFields = [
  "queryChars", "requestedLimit", "effectiveLimit", "omittedCount", "gatedHits", "backfillHits",
  "hits", "total", "truncated", "top", "recovery", "recoveryTop", "widerCandidates", "widerCandidateTop"
];
const executeFields = [
  "ok", "ms", "codeChars", "resultOriginalChars", "resultReturnedChars", "resultOriginalApproxTokens",
  "resultLimitTokens", "resultLimitChars", "resultTruncated", "logLines", "logsTruncated",
  "errorTruncated", "artifactReadCount", "artifactReadBytes", "codemodeHelpers", "operationSummary",
  "sources", "errorName", "recoveryHint", "sourceBasis"
];
const demoModelFields = [
  "auth", "model", "modelOverride", "openAiApiMode", "openAiApiModeRequested", "reasoningEffort",
  "reasoningEffortSource", "reasoningEffortOverride"
];

export const ALLOWED_EVENT_FIELDS: Readonly<Record<string, ReadonlySet<string>>> = {
  mcp_request: new Set(["accessMode", "apiKeyName", "subjectHash", "clientHash", "rayId", "requestId", "method", "status"]),
  search: new Set([...searchFields, "source", "responseChars", "ms"]),
  execute: new Set(executeFields),
  execute_unavailable: new Set(["codeChars"]),
  execute_logs_shaped: new Set(["clipped", "dropped", "totalLines"]),
  execute_detail_logs_capped: new Set(["cap", "emitted", "omitted"]),
  op: new Set(["id", "outcome", "attempts", "finalStatus", "reason", "caveat", "wordsOnly", "ms"]),
  artifact_write: new Set(["ownerHash", "bytes", "ms", "ok", "skipped", "errorName"]),
  artifact_read: new Set(["kind", "ownerHash", "bytes", "ms", "hit", "reason", "readCount", "ageMs"]),
  skill_read: new Set(["id", "shape", "requested", "retrievals", "from", "ms", "outcome"]),
  skill_canary: new Set(["ok", "checked", "pins", "ms", "errorClass"]),
  skill_canary_store_failed: new Set(["errorName"]),
  auth_reject: new Set(["status", "reason"]),
  register_limiter_failed: new Set(["errorName"]),
  // Here "code" is the OAuth provider's error identifier.
  oauth_error: new Set(["status", "code", "category", "reason"]),
  "demo-stream-drop": new Set(["frame", "error"]),
  "demo-chat-start": new Set([
    ...demoModelFields, "latestUserChars", "historyMessages", "historyChars", "userMessages", "subjectHash"
  ]),
  "demo-model-fallback": new Set(["fromModel", "toModel", "reason"]),
  "demo-step": new Set([
    "model", "step", "finishReason", "toolCalls", "toolResults", "tools", "textChars", "inputTokens",
    "outputTokens", "reasoningTokens", "totalTokens", "operationSummary", "evidenceState", "searchResults",
    "searchHits", "executeResults", "executeFailures", "executeTruncations"
  ]),
  "demo-chat": new Set([
    ...demoModelFields, "attemptedModels", "temperature", "openAiReasoningEffortSent",
    "inputTokens", "cacheReadTokens", "cacheWriteTokens", "outputTokens", "reasoningTokens", "totalTokens",
    "messages", "steps", "finishReason", "hadFinalText", "finalTextChars", "endedWithToolCalls",
    "finalNeededButMissing", "budgetExhausted", "stopReasonClass", "providerErrorName",
    "providerErrorStatus", "providerErrorProvider", "providerErrorModel", "providerErrorAttempt",
    "providerErrorTerminal", "searchCalls", "searchTruncatedCalls", "executeCalls", "searchRefusals",
    "executeRefusals", "unknownServiceSearches", "executeFailures", "executeResultTruncated",
    "recoveryHintedExecutes", "operationSummary", "ms"
  ]),
  "demo-chat-rejected": new Set(["status", "error"]),
  "demo-search": new Set([...searchFields, "responseChars", "ms"]),
  "demo-search-refused": new Set([
    "queryChars", "requestedLimit", "effectiveLimit", "omittedCount", "gatedHits", "backfillHits",
    "reason", "searchCalls", "searchRefusals"
  ]),
  "demo-execute-refused": new Set(["reason", "codeChars", "executeCalls", "executeRefusals"]),
  "demo-execute": new Set([
    ...executeFields, "evidenceSummary", "evidenceOutcome", "recoveryAdviceVisible",
    "recoveryAdviceDelivered", "recoveryAdviceSuppressed"
  ])
};

const forbiddenKeys = new Set([
  "query", "code", "answer", "payload", "secret", "token", "authorization", "cookie", "headers", "body",
  "prompt", "apikey", "accesstoken", "refreshtoken", "password"
]);

function sanitizeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeValue);
  if (value === null || typeof value !== "object") return typeof value === "function" ? undefined : value;
  return projectFields(value as Record<string, unknown>);
}

function projectFields(fields: Record<string, unknown>, allowed?: ReadonlySet<string>): Record<string, unknown> {
  const projected: Record<string, unknown> = Object.create(null);
  for (const key of Object.keys(fields)) {
    if (allowed ? allowed.has(key) : !forbiddenKeys.has(key.toLowerCase())) {
      projected[key] = sanitizeValue(fields[key]);
    }
  }
  return projected;
}

export function sanitizeEventFields(evt: string, fields: Record<string, unknown>): Record<string, unknown> {
  const allowed = Object.hasOwn(ALLOWED_EVENT_FIELDS, evt) ? ALLOWED_EVENT_FIELDS[evt] : undefined;
  const projected = projectFields(fields, allowed);
  delete projected.evt;
  return projected;
}

export function logEvent(evt: string, fields: Record<string, unknown>): void {
  try {
    console.log(JSON.stringify({ evt, ...sanitizeEventFields(evt, fields) }));
  } catch {
    // Never let telemetry break the request path.
  }
}

export async function hashPrefix(value: string, chars = 16): Promise<string> {
  return sha256HexPrefix(value, chars);
}

export async function artifactOwnerHashPrefix(owner: string | undefined): Promise<string | null> {
  return owner ? hashPrefix(owner) : null;
}

export async function logArtifactWrite(fields: {
  owner?: string;
  bytes: number;
  ms: number;
  ok: boolean;
  skipped?: string;
  errorName?: string;
}): Promise<void> {
  logEvent("artifact_write", {
    ownerHash: await artifactOwnerHashPrefix(fields.owner),
    bytes: fields.bytes,
    ms: fields.ms,
    ok: fields.ok,
    skipped: fields.skipped ?? null,
    errorName: fields.errorName ?? null
  });
}

export async function logArtifactRead(fields: {
  kind?: "read" | "info";
  owner?: string;
  bytes: number;
  ms: number;
  hit: boolean;
  reason?: string;
  readCount: number;
  ageMs?: number | null;
}): Promise<void> {
  logEvent("artifact_read", {
    kind: fields.kind ?? "read",
    ownerHash: await artifactOwnerHashPrefix(fields.owner),
    bytes: fields.bytes,
    ms: fields.ms,
    hit: fields.hit,
    reason: fields.reason ?? null,
    readCount: fields.readCount,
    ...(fields.ageMs !== undefined && fields.ageMs !== null ? { ageMs: fields.ageMs } : {})
  });
}

/**
 * Log one `codemode.skill.read` call: shape, retrieval provenance, and timing only
 * (no skill body, section text, or caller identity). `from` separates memo, cache,
 * and upstream latencies, which differ by orders of magnitude.
 */
export function logSkillRead(fields: {
  /** Exact catalog id requested, or null when the caller passed a non-id. */
  id: string | null;
  /** What was asked for: the whole skill, `##` sections, companion files, or a mix. */
  shape: "whole" | "sections" | "files" | "mixed";
  /** How many section keys were requested (0 for a whole read). */
  requested: number;
  /** Distinct pinned files this call had to retrieve. */
  retrievals: number;
  /** Retrieval provenance, most expensive wins: upstream > cache > memo. */
  from: "memo" | "cache" | "upstream" | "none";
  ms: number;
  outcome: "ok" | "error" | "soft-empty";
}): void {
  logEvent("skill_read", {
    id: fields.id,
    shape: fields.shape,
    requested: fields.requested,
    retrievals: fields.retrievals,
    from: fields.from,
    ms: fields.ms,
    outcome: fields.outcome
  });
}
