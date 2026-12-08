/**
 * Pure parser from one answering-agent spawn (`stream-json`) to a structured QA outcome
 * (no fs, spawn, clock, or network; shared with `test/fixtures/qa-agent-streams/`).
 * Only `transport` failures are retryable; `provider-safeguard` is terminal and never retried.
 */
import { createHash } from "node:crypto";
import { resolvedModelFromStream } from "./model-identity.mjs";

/**
 * Stored outcome schema version (stamped in `meta`). Bump on breaking shape or collection-contract
 * changes (v4: settings-free isolation + init MCP connection status + projected search results;
 * optional `resolvedModel` does not bump it).
 */
export const AGENT_RESULT_SCHEMA = "qa-agent-result-v4";

/** Exclusive failure classes; `unclassified` is the default for unrecognized provider errors. */
export const FAILURE_CLASSES = Object.freeze([
  "provider-safeguard",
  "transport",
  "timeout",
  "spawn",
  "protocol",
  "agent",
  "unclassified"
]);

/** Only transport failures may be retried. Everything else is terminal. */
const RETRYABLE_CLASSES = new Set(["transport"]);

/** Partition of read-containing executes (`bounded + truncated + guardFailed + hostDenied + otherFailed === total`). */
export const READ_EXECUTE_OUTCOMES = Object.freeze([
  "bounded",
  "truncated",
  "guardFailed",
  "hostDenied",
  "otherFailed"
]);

/** State of the last read-containing execute (`bounded` is the only success; `none` = no reads). */
export const FINAL_PROJECTION_STATES = Object.freeze([
  "none",
  "bounded",
  "truncated",
  "guard-failed",
  "host-denied",
  "other-failed"
]);

/** READ_EXECUTE_OUTCOMES bucket → its FINAL_PROJECTION_STATES name. */
const PROJECTION_STATE_OF = Object.freeze({
  bounded: "bounded",
  truncated: "truncated",
  guardFailed: "guard-failed",
  hostDenied: "host-denied",
  otherFailed: "other-failed"
});

/** Provider-safeguard notice markers checked on `resultMessage.is_error` responses (either suffices). */
const PROVIDER_SAFEGUARD_MARKERS = [
  "safeguards flagged this message",
  "real-time-cyber-safeguards-on-claude"
];

/** Narrow transport-error patterns; unmatched errors stay `unclassified` (non-retryable). */
const TRANSPORT_PATTERNS = [
  /API Error: Connection closed/i,
  /API Error:\s*529\s+Overloaded\b/i,
  /Connection error\b/i,
  /overloaded_error/i,
  /rate_limit_error/i,
  /ECONNRESET|ETIMEDOUT|EPIPE|fetch failed/i
];

/** Provider `subtype` values that mean the agent itself ran out of budget. */
const AGENT_SUBTYPES = new Set(["error_max_turns"]);

const FAILURE_EXCERPT_MAX_CHARS = 400;
const STDERR_EXCERPT_MAX_CHARS = 2000;
const TOOL_INPUT_SLICE_CHARS = 600;
const REPLACEMENT = "[REDACTED]";

/** Loss-boundary markers, mirroring eval/qa/analyze-composition.mjs and src/executor/run.ts. */
const LEADING_TRUNCATION_RE =
  /^\[TRUNCATED ~\d+ tok -> \d+; artifact=([0-9a-f-]{36}|absent|skipped); see SOURCE BASIS at end\](?:\n|$)/;
const TRUNCATION_LINE_RE = /(?:^|\n)(?:--- TRUNCATED ---(?:\s|$)|--- SOURCE BASIS ---(?:\n|$))/;
const CONSOLE_HEADER_RE = /\n\n--- console \(\d+(?: lines)?\) ---(?:\n|$)/;
/** Same shape the smoke lane matches: `artifact: id=<uuid> ` in a source basis. */
const ARTIFACT_HANDLE_RE = /artifact: id=([0-9a-f-]{36})[\s)]/g;
const UUID_RE = /^[0-9a-f-]{36}$/;
const ARTIFACT_INFO_RE = /\bcodemode\.artifact(?:\.info|_info)\s*\(/g;
const ARTIFACT_READ_RE = /\bcodemode\.artifact(?:\.read|_read)\s*\(/g;
/**
 * Only execute source can contain RUNNABLE artifact calls. Same rule
 * eval/qa/analyze-composition.mjs uses, so the two instruments agree on what an
 * execute entry is. A search query, a skill read, or any other tool input that
 * merely quotes `codemode.artifact.read(...)` is prose, not work.
 */
const isExecuteEntry = (tool) => String(tool ?? "").endsWith("execute");
/** The fail-loud envelope guard's exact wording (src/executor/providers.ts). */
const WRONG_ENVELOPE_MARKER = "is on the data payload, not the envelope";
/**
 * Host-authored artifact denial messages (src/executor/providers.ts). The map
 * is closed: an unrecognized failure is not invented into a new reason.
 */
const ARTIFACT_FAILURE_REASONS = [
  ["artifact not found", "not-found"],
  ["artifact read cap exceeded", "read-cap"],
  ["artifact info cap exceeded", "info-cap"],
  ["artifact is unavailable for this request", "unavailable"]
];

/**
 * Pattern-based scrub for text this repo cannot match against known secret
 * VALUES (unlike src/policy/redact.ts, which holds the env's secrets). Bounded
 * to credential-shaped strings so a diagnostic excerpt stays readable.
 */
const SECRET_PATTERNS = [
  [/\b(Bearer|Basic|Token)\s+[\w\-._~+/]+=*/gi, (_m, scheme) => `${scheme} ${REPLACEMENT}`],
  [/\b(sk|pk|rk|xoxb|xoxp|ghp|gho|glpat)-[A-Za-z0-9_\-]{8,}/g, () => REPLACEMENT],
  [/\b([A-Za-z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD))\s*[=:]\s*["']?[^\s"']{8,}["']?/g, (_m, name) => `${name}=${REPLACEMENT}`],
  [/(https?:\/\/)[^/\s:@]+:[^/\s@]+@/g, (_m, scheme) => `${scheme}${REPLACEMENT}@`]
];

function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

function redact(text) {
  let out = text;
  for (const [pattern, replacer] of SECRET_PATTERNS) out = out.replace(pattern, replacer);
  return out;
}

/** Redact first, then bound — never the other way around. */
function excerpt(text, maxChars) {
  const scrubbed = redact(String(text ?? ""));
  return scrubbed.length <= maxChars ? scrubbed : `${scrubbed.slice(0, maxChars - 1)}…`;
}

function numberOrNull(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Per-turn usage as the provider emitted it. Absent counters stay null: a
 * character count is NOT a token count and this parser never substitutes one.
 *
 * `turn` MUST be the assistant-message ordinal, not the number of usage records
 * collected so far — a turn that emits no usage block would otherwise shift
 * every later turn's label down by one.
 */
function perTurnUsage(rawUsage, turn) {
  if (rawUsage === null || typeof rawUsage !== "object") return null;
  const record = {
    turn,
    inputTokens: numberOrNull(rawUsage.input_tokens),
    outputTokens: numberOrNull(rawUsage.output_tokens),
    cacheCreationInputTokens: numberOrNull(rawUsage.cache_creation_input_tokens),
    cacheReadInputTokens: numberOrNull(rawUsage.cache_read_input_tokens)
  };
  const hasAnyCounter = [
    record.inputTokens,
    record.outputTokens,
    record.cacheCreationInputTokens,
    record.cacheReadInputTokens
  ].some((v) => v !== null);
  return hasAnyCounter ? record : null;
}

function markerHit(text, markers) {
  return markers.some((marker) => text.includes(marker));
}

function isTruncated(text) {
  const value = String(text ?? "");
  const consoleMatch = CONSOLE_HEADER_RE.exec(value);
  const beforeConsole = consoleMatch ? value.slice(0, consoleMatch.index) : value;
  return LEADING_TRUNCATION_RE.test(beforeConsole) || TRUNCATION_LINE_RE.test(beforeConsole);
}

function countMatches(text, regex) {
  return String(text ?? "").match(regex)?.length ?? 0;
}

/**
 * Classify the terminal outcome. Order is load-bearing: a spawn/timeout is
 * decided before any stream inspection (there may be no stream at all), and a
 * provider safeguard is decided before transport so a blocked request can
 * never be reclassified into the one retryable class.
 */
function classifyFailure({
  spawnError,
  status,
  signal,
  resultMessage,
  sawAnyMessage,
  hadMcpCall,
  protocolIssue
}) {
  const terminal = {
    subtype: resultMessage?.subtype ?? null,
    exitStatus: numberOrNull(status),
    signal: signal ?? null
  };
  const make = (klass, reason, message) => ({
    class: klass,
    reason,
    retryable: RETRYABLE_CLASSES.has(klass),
    messageExcerpt: message ? excerpt(message, FAILURE_EXCERPT_MAX_CHARS) : null,
    ...terminal
  });

  if (spawnError) {
    const code = spawnError.code ?? null;
    const timedOut = code === "ETIMEDOUT" || signal === "SIGTERM" || signal === "SIGKILL";
    return timedOut
      ? make("timeout", "agent process exceeded its wall-clock budget", spawnError.message)
      : make("spawn", "agent process could not be started", spawnError.message);
  }

  if (resultMessage?.is_error) {
    const text = String(resultMessage.result ?? "");
    if (markerHit(text, PROVIDER_SAFEGUARD_MARKERS)) {
      return make(
        "provider-safeguard",
        hadMcpCall
          ? "provider safeguard blocked the request after an MCP call"
          : "provider safeguard blocked the request before any MCP call",
        text
      );
    }
    if (TRANSPORT_PATTERNS.some((pattern) => pattern.test(text))) {
      return make("transport", "provider transport error", text);
    }
    if (AGENT_SUBTYPES.has(resultMessage.subtype)) {
      return make("agent", `agent stopped on provider subtype ${resultMessage.subtype}`, text);
    }
    return make("unclassified", "provider reported an error with no recognized shape", text);
  }

  if (protocolIssue) {
    return make("protocol", protocolIssue, null);
  }

  if (!resultMessage) {
    return make(
      "protocol",
      sawAnyMessage
        ? "agent stream ended without a result message"
        : "agent produced no parsable stream messages",
      null
    );
  }

  // A clean-looking result message is NOT proof of a clean run: the CLI can emit
  // a complete answer and still exit nonzero or die on a signal. Treating that
  // as success let the answer through to a paid judge. Deliberately last, so a
  // provider-classified error (including the one retryable class) keeps its more
  // specific class — a transport blip legitimately exits nonzero.
  if (typeof status === "number" && status !== 0) {
    return make("unclassified", `agent process exited with status ${status} despite a clean result message`, null);
  }
  if (signal) {
    return make("unclassified", `agent process was terminated by ${signal} despite a clean result message`, null);
  }

  return null;
}

/**
 * Classify a read-containing execute (precedence is load-bearing):
 * 1. guardFailed (envelope guard fired) -> 2. hostDenied (host denial / ok:false) ->
 * 3. otherFailed -> 4. truncated -> 5. bounded.
 */
function classifyReadExecute(entry, result) {
  if (result.includes(WRONG_ENVELOPE_MARKER)) return { bucket: "guardFailed", reason: null };
  const reason = ARTIFACT_FAILURE_REASONS.find(([marker]) => result.includes(marker))?.[1] ?? null;
  if (reason) return { bucket: "hostDenied", reason };
  const envelope = parseVisibleArtifactEnvelope(result);
  if (envelope?.ok === false) {
    const kind = typeof envelope.error?.kind === "string" ? envelope.error.kind : "unknown";
    return {
      bucket: "hostDenied",
      reason: ["not-found", "read-cap", "info-cap", "unavailable"].includes(kind) ? kind : "unknown"
    };
  }
  if (Boolean(entry.isError) || result.startsWith("Execution failed:")) {
    return { bucket: "otherFailed", reason: null };
  }
  if (isTruncated(result)) return { bucket: "truncated", reason: null };
  return { bucket: "bounded", reason: null };
}

function parseVisibleArtifactEnvelope(result) {
  const withoutLeading = String(result ?? "").replace(LEADING_TRUNCATION_RE, "");
  const body = withoutLeading.split(CONSOLE_HEADER_RE)[0];
  try {
    const parsed = JSON.parse(body);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Derive execute-scoped artifact-continuation metrics from model-visible transcript entries:
 * - `callSites`: static textual occurrences in execute source (not a runtime call count).
 * - `readExecutes`: read-containing executes partitioned by `READ_EXECUTE_OUTCOMES`.
 * - `readOutcomes`: visible-result evidence (`successful` requires bounded + `ok: true`).
 * - `finalProjection`: state of the last read-containing execute. `readBytes` stays null.
 */
function artifactOutcomes(transcript) {
  const readExecutes = { total: 0 };
  for (const outcome of READ_EXECUTE_OUTCOMES) readExecutes[outcome] = 0;
  const readOutcomes = { total: 0, successful: 0, denied: 0, indeterminate: 0 };
  const out = {
    handlesObserved: 0,
    callSites: { info: 0, read: 0 },
    readExecutes,
    readOutcomes,
    hostDenialReasons: {},
    finalProjection: "none",
    readBytes: null
  };
  const handles = new Set();

  for (const entry of transcript) {
    // Execute-scoped: non-execute tools cannot run artifact calls or receive handles.
    if (!isExecuteEntry(entry.tool)) continue;

    const result = typeof entry.result === "string" ? entry.result : "";
    const leadingMatch = LEADING_TRUNCATION_RE.exec(result);
    if (leadingMatch && UUID_RE.test(leadingMatch[1])) handles.add(leadingMatch[1]);
    for (const match of result.matchAll(ARTIFACT_HANDLE_RE)) handles.add(match[1]);

    const input = String(entry.input ?? "");
    out.callSites.info += countMatches(input, ARTIFACT_INFO_RE);
    const readSites = countMatches(input, ARTIFACT_READ_RE);
    out.callSites.read += readSites;
    if (readSites === 0) continue;

    const { bucket, reason } = classifyReadExecute(entry, result);
    readExecutes.total += 1;
    readExecutes[bucket] += 1;
    readOutcomes.total += 1;
    if (bucket === "hostDenied") {
      readOutcomes.denied += 1;
    } else if (bucket === "bounded" && parseVisibleArtifactEnvelope(result)?.ok === true) {
      // Fail-closed success proof: only a bounded execute whose visible body parses as `{ ok: true }`
      // counts (never source inspection); projected non-envelope answers stay `indeterminate`.
      readOutcomes.successful += 1;
    } else {
      readOutcomes.indeterminate += 1;
    }
    if (reason) out.hostDenialReasons[reason] = (out.hostDenialReasons[reason] ?? 0) + 1;
    out.finalProjection = PROJECTION_STATE_OF[bucket];
  }

  out.handlesObserved = handles.size;
  return out;
}

/**
 * Parse ONE answering-agent spawn into ONE structured outcome.
 *
 * @param {object} spawn                 The spawnSync-shaped result.
 * @param {string} spawn.stdout          `--output-format stream-json` stream.
 * @param {string} spawn.stderr          Raw stderr (hashed + excerpted, never stored whole).
 * @param {number|null} spawn.status     Exit status.
 * @param {string|null} spawn.signal     Terminating signal.
 * @param {{message: string, code?: string}} [spawn.spawnError]  spawnSync's own `error`.
 * @param {object}   [options]
 * @param {number|null} [options.promptChars]   Prompt size, recorded verbatim.
 * @param {(toolName: string) => boolean} [options.keepWholeResult]
 *        Which tools' RESULTS are kept whole (default: execute). Downstream
 *        analyzers parse those bodies; other tools stay sliced.
 * @param {(toolName: string) => boolean} [options.keepWholeInput]
 *        Which tools' INPUTS are kept whole (default: same as keepWholeResult).
 *        `search` needs its whole query even though its result is projected,
 *        because the query IS the routing behaviour under test.
 * @param {(toolName: string, resultText: string) => object|null} [options.projectResult]
 *        Bounded evidence for a tool whose result is NOT kept whole. A
 *        non-null return is stored as `resultProjection`. Used for `search`,
 *        where the whole body is mostly prose but the ranking is the measurement.
 * @param {string|null} [options.requestedModel]
 *        The `--model` value the call asked for (an alias or an exact ID). It picks the
 *        `modelUsage` key when `init.model` does not name a `claude-` model.
 * @param {string|null} [options.requiredMcpServerName]
 *        Require this server to appear as connected in the system init event.
 * @returns {object} the structured outcome (see AGENT_RESULT_SCHEMA).
 */
export function parseAgentResult(spawn, options = {}) {
  const { stdout = "", stderr = "", status = null, signal = null, spawnError = null } = spawn ?? {};
  const keepWholeResult = options.keepWholeResult ?? ((tool) => tool.endsWith("execute"));
  const keepWholeInput = options.keepWholeInput ?? keepWholeResult;
  const projectResult = options.projectResult ?? (() => null);
  const promptChars = options.promptChars ?? null;
  const requiredMcpServerName = options.requiredMcpServerName ?? null;

  const transcript = [];
  const perTurn = [];
  let answer = "";
  let costUsd = null;
  let turns = null;
  let finalUsage = null;
  let resultMessage = null;
  let mcpServers = null;
  let initModel = null;
  let sawAnyMessage = false;
  let protocolIssue = null;
  // Stream events can hold separate content blocks from the same message.
  // Keep usage event numbers separate from transcript message ordinals.
  let assistantEventOrdinal = 0;
  let assistantOrdinal = 0;
  let previousAssistantMessageId = null;

  for (const [lineIndex, line] of String(stdout).split("\n").entries()) {
    if (!line.trim().startsWith("{")) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      protocolIssue ??= `agent stream contained malformed JSON on line ${lineIndex + 1}`;
      continue;
    }
    sawAnyMessage = true;

    if (msg.type === "system" && msg.subtype === "init") {
      initModel = typeof msg.model === "string" ? msg.model : null;
      mcpServers = Array.isArray(msg.mcp_servers)
        ? msg.mcp_servers.map((server) => ({
            name: String(server?.name ?? ""),
            status: String(server?.status ?? "")
          }))
        : [];
    } else if (msg.type === "assistant" && Array.isArray(msg.message?.content)) {
      assistantEventOrdinal += 1;
      const messageId = typeof msg.message.id === "string" && msg.message.id.length > 0
        ? msg.message.id
        : null;
      if (messageId === null || messageId !== previousAssistantMessageId) assistantOrdinal += 1;
      previousAssistantMessageId = messageId;
      const usage = perTurnUsage(msg.message.usage ?? null, assistantEventOrdinal);
      if (usage) perTurn.push(usage);
      for (const block of msg.message.content) {
        if (block.type !== "tool_use") continue;
        const rawInput = JSON.stringify(block.input ?? {});
        transcript.push({
          toolUseId: block.id,
          assistantTurn: assistantOrdinal,
          assistantTurnBasis: messageId === null ? "event" : "message-id",
          tool: block.name,
          input: keepWholeInput(String(block.name)) ? rawInput : rawInput.slice(0, TOOL_INPUT_SLICE_CHARS)
        });
      }
    } else if (msg.type === "user" && Array.isArray(msg.message?.content)) {
      for (const block of msg.message.content) {
        if (block.type !== "tool_result") continue;
        const entry = transcript.find((t) => t.toolUseId === block.tool_use_id);
        if (!entry) continue;
        const text = Array.isArray(block.content)
          ? block.content.map((c) => c.text ?? "").join("")
          : String(block.content ?? "");
        entry.resultChars = text.length;
        entry.isError = Boolean(block.is_error);
        if (keepWholeResult(String(entry.tool))) {
          entry.result = text;
        } else {
          // Bounded evidence only, and only where a projector is wired. A
          // tool with neither stays a name, an input and a size — as before.
          const projection = projectResult(String(entry.tool), text);
          if (projection) entry.resultProjection = projection;
        }
      }
    } else if (msg.type === "result") {
      resultMessage = msg;
      costUsd = numberOrNull(msg.total_cost_usd);
      turns = numberOrNull(msg.num_turns);
      finalUsage = msg.usage ?? null;
      // A provider notice is not a candidate answer: `answer` stays empty for
      // any errored result so no downstream consumer can grade it as one.
      answer = msg.is_error ? "" : (msg.result ?? "");
    }
  }

  if (requiredMcpServerName) {
    const required = mcpServers?.find((server) => server.name === requiredMcpServerName);
    if (!required || required.status !== "connected") {
      protocolIssue ??=
        `required MCP server ${requiredMcpServerName} was ${required?.status || "not reported"} in system init`;
    }
  }

  const failure = classifyFailure({
    spawnError,
    status,
    signal,
    resultMessage,
    sawAnyMessage,
    hadMcpCall: transcript.length > 0,
    protocolIssue
  });
  const stderrText = String(stderr ?? "");

  return {
    schema: AGENT_RESULT_SCHEMA,
    resolvedModel: resolvedModelFromStream({
      requested: options.requestedModel ?? null,
      initModel,
      modelUsage: resultMessage?.modelUsage
    }),
    answer: failure ? "" : answer,
    transcript,
    turns,
    costUsd,
    promptChars,
    mcpServers,
    usage: {
      final: finalUsage,
      perTurn,
      perTurnAvailable: perTurn.length > 0
    },
    failure,
    stderr: stderrText
      ? { chars: stderrText.length, sha256: sha256(stderrText), excerpt: excerpt(stderrText, STDERR_EXCERPT_MAX_CHARS) }
      : null,
    artifacts: artifactOutcomes(transcript)
  };
}
