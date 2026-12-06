/** NG publishes its native schemas and returns flat rows. Catalog builders use these same projections. */
function record(value: unknown): Record<string, unknown> | undefined {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

function stripOutputSchema(value: unknown, stripRootCandidates: boolean, atRoot: boolean): unknown {
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((item) => {
      const updated = stripOutputSchema(item, stripRootCandidates, atRoot);
      if (updated !== item) changed = true;
      return updated;
    });
    return changed ? next : value;
  }
  const node = record(value);
  if (!node) return value;
  const drop = (key: string) =>
    key === "mine" || key === "placeholder" || (atRoot && stripRootCandidates && key === "candidates");
  let changed = false;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(node)) {
    if (key === "properties") {
      const props = record(item);
      if (props) {
        let propsChanged = false;
        const nextProps: Record<string, unknown> = {};
        for (const [propKey, propSchema] of Object.entries(props)) {
          if (drop(propKey)) {
            propsChanged = true;
            continue;
          }
          const nextSchema = stripOutputSchema(propSchema, stripRootCandidates, false);
          if (nextSchema !== propSchema) propsChanged = true;
          nextProps[propKey] = nextSchema;
        }
        if (propsChanged) {
          changed = true;
          out[key] = nextProps;
        } else {
          out[key] = item;
        }
        continue;
      }
    }
    if (key === "required" && Array.isArray(item)) {
      const nextReq = item.filter((req) => !(typeof req === "string" && drop(req)));
      if (nextReq.length !== item.length) {
        changed = true;
        if (nextReq.length > 0) out[key] = nextReq;
        continue;
      }
    }
    if (key === "dependentSchemas") {
      const deps = record(item);
      if (deps) {
        let depsChanged = false;
        const nextDeps: Record<string, unknown> = {};
        for (const [depKey, depVal] of Object.entries(deps)) {
          if (drop(depKey)) {
            depsChanged = true;
            continue;
          }
          const nextSchema = stripOutputSchema(depVal, stripRootCandidates, atRoot);
          if (nextSchema !== depVal) depsChanged = true;
          nextDeps[depKey] = nextSchema;
        }
        if (depsChanged) {
          changed = true;
          if (Object.keys(nextDeps).length > 0) out[key] = nextDeps;
        } else {
          out[key] = item;
        }
        continue;
      }
    }
    if (key === "dependentRequired" || key === "dependencies") {
      const deps = record(item);
      if (deps) {
        let depsChanged = false;
        const nextDeps: Record<string, unknown> = {};
        for (const [depKey, depVal] of Object.entries(deps)) {
          if (drop(depKey)) {
            depsChanged = true;
            continue;
          }
          if (Array.isArray(depVal)) {
            const filtered = depVal.filter((req) => !(typeof req === "string" && drop(req)));
            if (filtered.length !== depVal.length) depsChanged = true;
            if (filtered.length > 0) nextDeps[depKey] = filtered;
            else depsChanged = true;
          } else if (key === "dependencies" && record(depVal)) {
            const nextSchema = stripOutputSchema(depVal, stripRootCandidates, atRoot);
            if (nextSchema !== depVal) depsChanged = true;
            nextDeps[depKey] = nextSchema;
          } else {
            nextDeps[depKey] = depVal;
          }
        }
        if (depsChanged) {
          changed = true;
          if (Object.keys(nextDeps).length > 0) out[key] = nextDeps;
        } else {
          out[key] = item;
        }
        continue;
      }
    }
    if (key === "const") {
      const projected = stripValue(item, stripRootCandidates && atRoot);
      if (projected !== item) changed = true;
      out[key] = projected;
      continue;
    }
    if (key === "enum" && Array.isArray(item)) {
      let enumChanged = false;
      const nextEnum = item.map((entry) => {
        const projected = stripValue(entry, stripRootCandidates && atRoot);
        if (projected !== entry) enumChanged = true;
        return projected;
      });
      if (enumChanged) changed = true;
      out[key] = enumChanged ? nextEnum : item;
      continue;
    }
    const childAtRoot = atRoot && (key === "anyOf" || key === "oneOf");
    const nextItem = stripOutputSchema(item, stripRootCandidates, childAtRoot);
    if (nextItem !== item) {
      changed = true;
      if (key === "oneOf" && Array.isArray(nextItem)) {
        // Stripping fields can collapse distinct exclusive arms into overlapping ones; widen to anyOf
        // (preserving conjunction via allOf if anyOf is already present on this node).
        if (Array.isArray(node.anyOf)) {
          const existingAllOf = Array.isArray(out.allOf) ? (out.allOf as unknown[]) : [];
          out.allOf = [...existingAllOf, { anyOf: nextItem }];
        } else {
          out.anyOf = nextItem;
        }
        continue;
      }
    }
    if (key === "allOf" && Array.isArray(out.allOf) && Array.isArray(nextItem)) {
      out.allOf = [...nextItem, ...out.allOf];
      continue;
    }
    out[key] = nextItem;
  }
  return changed ? out : value;
}

export function lumenloopOutputSchema(operationId: string, upstream: unknown): unknown {
  return stripOutputSchema(upstream, operationId === "lumenloop.projects_search", true);
}

function stripFilteredFields(value: unknown): unknown {
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((item) => {
      const updated = stripFilteredFields(item);
      if (updated !== item) changed = true;
      return updated;
    });
    return changed ? next : value;
  }
  const object = record(value);
  if (!object) return value;
  let changed = false;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(object)) {
    if (key === "mine" || key === "placeholder") {
      changed = true;
      continue;
    }
    const nextItem = stripFilteredFields(item);
    if (nextItem !== item) changed = true;
    out[key] = nextItem;
  }
  return changed ? out : value;
}

function stripValue(value: unknown, stripRootCandidates: boolean): unknown {
  const cleaned = stripFilteredFields(value);
  if (!stripRootCandidates) return cleaned;
  const payload = record(cleaned);
  if (!payload || !Object.hasOwn(payload, "candidates")) return cleaned;
  const { candidates: _candidates, ...rest } = payload;
  return rest;
}

export function normalizeLumenloopOutput(operationId: string, data: unknown): unknown {
  return stripValue(data, operationId === "lumenloop.projects_search");
}

export function filterLumenloopNextTools(data: unknown, allowed: ReadonlySet<string>): unknown {
  const payload = record(data);
  if (!payload) return data;
  let result: Record<string, unknown> | undefined;
  for (const [key, value] of Object.entries(payload)) {
    const section = record(value);
    if (!section) continue;
    if (key === "empty" && Array.isArray(section.next)) {
      const next = section.next.filter((suggestion) => {
        const tool = record(suggestion)?.tool;
        return typeof tool === "string" && allowed.has(tool);
      });
      if (next.length !== section.next.length) {
        result ??= { ...payload };
        result[key] = { ...section, next };
      }
      continue;
    }
    if (section.next !== undefined && section.next !== null) {
      const next = record(section.next);
      if (!next || typeof next.tool !== "string" || !allowed.has(next.tool)) {
        result ??= { ...payload };
        result[key] = { ...section, next: null };
      }
    }
  }
  return result ?? data;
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
