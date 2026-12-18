---
id: cs-013
service: canonical-source
status: reported-upstream
discovered: 2026-12-16
upstreamTitle: "DynamicWorkerExecutor drops empty error messages and reports a successful undefined result"
evidence:
  - "2026-12-16 direct workerd executions with @cloudflare/codemode 0.5.9 and a LOADER binding, repeated independently by Gemini 4 Neon. Both empty throws and a genuine return undefined preserved logs but omitted error."
  - "2026-12-16 existing report https://github.com/cloudflare/agents/issues/4089 and open fix https://github.com/cloudflare/agents/pull/4092 cover this behavior."
  - "Source at https://github.com/cloudflare/agents/blob/c0b41c0c2c0b839eb3232860bf87afc0134960d6/packages/codemode/src/executor.ts#L615 and npm dist/index.js:419 checks response.error for truthiness."
recurrences:
  - date: 2026-12-18
    evidence: "@cloudflare/codemode@0.5.10 still tests response.error for truthiness at dist/index.js line 421. In workerd the unwrapped DynamicWorkerExecutor preserved logs but omitted error for both empty throws and a successful undefined return. PR https://github.com/cloudflare/agents/pull/4092 remains open with conflicts. Keep the Raven wrapper."
---

## Finding

`DynamicWorkerExecutor` drops the error when sandbox code throws an empty string or an Error with
an empty message. A caller cannot distinguish these failures from a successful `return undefined`.

## Evidence

Use `@cloudflare/codemode` 0.5.9 in a Worker with a Worker Loader binding named `LOADER`.
Run the following code inside a handler with access to `env`.

```ts
const executor = new DynamicWorkerExecutor({ loader: env.LOADER });
for (const body of ['throw ""', 'throw new Error("")', 'return undefined', 'throw "x"']) {
  const out = await executor.execute(`async () => { console.log("seen"); ${body}; }`, []);
  console.log(body, "error" in out, out.error, out.logs);
}
```

All four calls preserve the log. Only the last call returns an error field.
The generated catch block preserves the empty string. The host then checks `if (response.error)`
and takes the success branch. The nonempty throw exercises the earlier correction tracked by cs-012.

## Recommendation

Check for the presence of an error even when its message is empty. Preserve the successful
`undefined` case. Verify the published package against both throws and both controls before retirement.
