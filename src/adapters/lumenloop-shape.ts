/** NG publishes its native schemas and returns flat rows. Catalog builders use these same projections. */
export function lumenloopInputSchema(_operationId: string, upstream: unknown): unknown {
  return upstream;
}

export function lumenloopOutputSchema(_operationId: string, upstream: unknown): unknown {
  return upstream;
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

function publicRow(row: unknown): unknown {
  const object = record(row);
  if (!object || !Object.hasOwn(object, "mine")) return row;
  const { mine: _mine, ...publicFields } = object;
  return publicFields;
}

export function normalizeLumenloopOutput(operationId: string, data: unknown): unknown {
  const payload = record(data);
  if (!payload) return data;
  const result = { ...payload };
  for (const key of ["items", "documents"]) {
    if (Array.isArray(payload[key])) result[key] = payload[key].map(publicRow);
  }
  for (const key of ["item", "document"]) {
    if (Object.hasOwn(payload, key)) result[key] = publicRow(payload[key]);
  }
  const similar = record(payload.similar);
  if (Array.isArray(similar?.items)) result.similar = { ...similar, items: similar.items.map(publicRow) };
  if (operationId === "lumenloop.projects_search") delete result.candidates;
  return result;
}

export function filterLumenloopNextTools(data: unknown, allowed: ReadonlySet<string>): unknown {
  const payload = record(data);
  const empty = record(payload?.empty);
  if (!Array.isArray(empty?.next)) return data;
  const next = empty.next.filter((suggestion) => {
    const tool = record(suggestion)?.tool;
    return typeof tool === "string" && allowed.has(tool);
  });
  return { ...payload, empty: { ...empty, next } };
}

export function hasUnverifiedLumenloopMatch(operationId: string, data: unknown, requireVia: boolean): boolean {
  const payload = record(data);
  if (!payload) return false;
  if (operationId === "lumenloop.projects_get" && payload.item == null) {
    const similarItems = record(payload.similar)?.items;
    if (Array.isArray(similarItems) && similarItems.length > 0) return true;
    if (Array.isArray(payload.candidates) && payload.candidates.length > 0) return true;
  }
  for (const rows of [payload.documents, payload.items]) {
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      const via = record(record(row)?.match)?.via;
      if (via === "meaning" || via === "like") return true;
      if (requireVia && (typeof via !== "string" || !/^[a-z][a-z0-9_]*$/u.test(via))) return true;
    }
  }
  return false;
}

export function extractLumenloopNotice(data: unknown): { code: string; text?: string } | undefined {
  const notice = record(record(data)?.notice);
  if (typeof notice?.code !== "string") return undefined;
  return { code: notice.code, ...(typeof notice.text === "string" ? { text: notice.text } : {}) };
}
