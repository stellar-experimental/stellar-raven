---
id: cs-014
service: canonical-source
status: reported-upstream
discovered: 2026-12-22
upstreamTitle: "codemode: DynamicWorkerExecutor.execute() rejects and loses logs when a thrown value cannot be converted to a string"
evidence:
  - "2026-12-22: @cloudflare/codemode 0.5.11 and 0.5.10 in workerd (Miniflare 4, Worker Loader binding). On both versions execute() rejected for all three values, and throw \"x\" returned error \"x\" with its logs."
  - upstream issue filed 2026-12-22: https://github.com/cloudflare/agents/issues/4142
recurrences:
  - date: 2026-12-26
    evidence: "Fixed on cloudflare/agents main, not yet released. PR https://github.com/cloudflare/agents/pull/4143 merged 2026-12-23T17:37:23Z (80f6af70) and issue 4142 closed with it. npm latest is still @cloudflare/codemode 0.5.11, where execute() rejected for all three values in workerd (Miniflare 5, Worker Loader binding). The same test on executor.ts from 80f6af70 returned error 'Unserializable error thrown' with the logs for all three. throw \"x\" and a normal return were unchanged on both. Recheck the first npm release after 0.5.11."
---

## Finding

`DynamicWorkerExecutor.execute()` rejects when sandbox code throws a value that cannot be converted
to a string. The caller gets no `{ error, logs }` result, so it loses the console output of the run.

## Evidence

Use `@cloudflare/codemode` 0.5.11 in a Worker with a Worker Loader binding named `LOADER`.
Run the following code inside a handler with access to `env`.

```ts
const executor = new DynamicWorkerExecutor({ loader: env.LOADER });
const bodies = [
  'throw "x"',
  'throw Object.create(null)',
  'throw { toString() { throw new Error("no string"); } }',
  'const e = new Error("m"); Object.defineProperty(e, "message", { get() { throw new Error("no message"); } }); throw e',
];
for (const body of bodies) {
  try {
    const out = await executor.execute(`async () => { console.log("seen"); ${body}; }`, []);
    console.log(body, "returned", out.error, out.logs);
  } catch (err) {
    console.log(body, "execute() rejected", String(err));
  }
}
```

The first call returns `error: "x"` and `logs: ["seen"]`. The other three calls reject:

- `throw Object.create(null)` rejects with `TypeError: Cannot convert object to primitive value`.
- The object whose `toString` throws rejects with `Error: no string`.
- The Error whose `message` getter throws rejects with `Error: no message`.

The generated sandbox catch block builds the error text with
`err instanceof Error ? err.message || String(err) : String(err)`
([`executor.ts` line 538](https://github.com/cloudflare/agents/blob/e2cd0175c917f2e04c4ea6f626fa733bfece6673/packages/codemode/src/executor.ts#L538)).
That expression can throw. When it does, the exception leaves the catch block.

A host that needs the logs must wrap the user code itself. Raven does that today.

## Recommendation

Guard the conversion in the generated catch block. When it throws, return a fixed fallback message
together with the logs. The three values above and `throw "x"` make a complete test.
