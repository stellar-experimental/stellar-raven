/**
 * Shared isolate-scoped execute runner cache (used by both `/mcp` in `src/server.ts`
 * and `/playground` in `src/demo/tools.ts`). Lazy-imports `./run.ts` so callers that
 * don't hit `execute` never load `@cloudflare/codemode`.
 *
 * Keyed per `Env` object via WeakMap + in-flight Promise so distinct environments never
 * share captured bindings/secrets and concurrent cold calls construct only one runner.
 * Each invocation passes its own `ExecuteCallContext`, keeping MCP artifact ownership
 * and Playground ownerless runs isolated.
 */
import type { ExecuteRunner } from "./run.ts";
import { modelBoundaryMaxTokensFromEnv } from "../policy/truncate.ts";

type RunnerEntry = {
  maxTokens: number;
  promise: Promise<ExecuteRunner>;
};

const runnerByEnv = new WeakMap<object, RunnerEntry>();
const canonicalEnvByCopy = new WeakMap<object, Env>();
let executeRunnerModule: Promise<typeof import("./run.ts")> | undefined;

/**
 * Associate a per-request shallow `Env` wrapper (such as OAuth's `providerEnv` copy)
 * with its underlying Worker `env` so both share the same cached execute runner without
 * conflating distinct test or worker environments.
 */
export function registerCanonicalEnv(copy: Env, original: Env): Env {
  const root = canonicalEnvByCopy.get(original as unknown as object) ?? original;
  canonicalEnvByCopy.set(copy as unknown as object, root);
  return copy;
}

export function getExecuteRunner(env: Env): Promise<ExecuteRunner> {
  const canonical = canonicalEnvByCopy.get(env as unknown as object) ?? env;
  const modelBoundaryMaxTokens = modelBoundaryMaxTokensFromEnv(canonical as unknown as Record<string, unknown>);
  const envKey = canonical as unknown as object;
  const cached = runnerByEnv.get(envKey);
  if (cached && cached.maxTokens === modelBoundaryMaxTokens) {
    return cached.promise;
  }
  const promise = (executeRunnerModule ??= import("./run.ts"))
    .then(({ createExecuteRunner }) => createExecuteRunner(canonical, { modelBoundaryMaxTokens }))
    .catch((err) => {
      if (runnerByEnv.get(envKey)?.promise === promise) runnerByEnv.delete(envKey);
      throw err;
    });
  runnerByEnv.set(envKey, { maxTokens: modelBoundaryMaxTokens, promise });
  return promise;
}
