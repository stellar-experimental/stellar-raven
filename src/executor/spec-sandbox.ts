/**
 * Host-side `$ref` resolution for the spec served by `execute`'s `codemode.spec()` over host RPC
 * (`providers.ts`). Injecting `const codemode` in-source would shadow the `codemode` provider
 * global (`skill.read`, `artifact.*`, etc.), so the sandbox asks the host instead. Pure module
 * (no `cloudflare:workers` import).
 */

/**
 * Resolve internal `#/` refs inline, mark cycles with `{ $circular }`, and leave external refs
 * untouched. Mirrors `@cloudflare/codemode` `createOpenApiSandboxCode`'s `__resolveRefs`
 * cache/clone/circular semantics.
 */
export function resolveSpecRefs(spec: unknown): unknown {
  const refCache = new Map<string, unknown>();
  const resolve = (obj: unknown, root: unknown, seen = new Set<string>()): unknown => {
    if (obj === null || obj === undefined) return obj;
    if (typeof obj !== "object") return obj;
    if (Array.isArray(obj)) return obj.map((item) => resolve(item, root, seen));

    const record = obj as Record<string, unknown>;
    if (Object.prototype.hasOwnProperty.call(record, "$ref") && typeof record.$ref === "string") {
      const ref = record.$ref;
      if (seen.has(ref)) return { $circular: ref };
      if (!ref.startsWith("#/")) return obj;
      if (refCache.has(ref)) return structuredClone(refCache.get(ref));
      seen.add(ref);

      const parts = ref
        .slice(2)
        .split("/")
        .map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
      let resolved: unknown = root;
      for (const part of parts) {
        resolved = (resolved as Record<string, unknown> | undefined)?.[part];
      }
      const result = resolve(resolved, root, seen);
      seen.delete(ref);
      refCache.set(ref, result);
      return structuredClone(result);
    }

    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(record)) result[key] = resolve(value, root, seen);
    return result;
  };
  return resolve(spec, spec);
}
