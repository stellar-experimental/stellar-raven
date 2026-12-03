/** NG publishes its native schemas and returns flat rows. Catalog builders use these same projections. */
export function lumenloopInputSchema(_operationId: string, upstream: unknown): unknown {
  return upstream;
}

export function lumenloopOutputSchema(_operationId: string, upstream: unknown): unknown {
  return upstream;
}

export function normalizeLumenloopOutput(_operationId: string, data: unknown): unknown {
  return data;
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

export function extractLumenloopMatchVias(data: unknown): Set<string> {
  const payload = record(data);
  const vias = new Set<string>();
  for (const rows of [payload?.documents, payload?.items]) {
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      const via = record(record(row)?.match)?.via;
      if (typeof via === "string") vias.add(via);
    }
  }
  return vias;
}

export function extractLumenloopNotice(data: unknown): { code: string; text?: string } | undefined {
  const notice = record(record(data)?.notice);
  if (typeof notice?.code !== "string") return undefined;
  return { code: notice.code, ...(typeof notice.text === "string" ? { text: notice.text } : {}) };
}
