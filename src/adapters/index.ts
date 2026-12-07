/** Dispatch a catalog entry to its host-side service adapter (ARCHITECTURE.md). */
import type { CatalogEntry } from "../catalog/types.ts";
import { callLumenloop } from "./lumenloop.ts";
import { callScout } from "./scout.ts";
import { callStellarDocs } from "./stellar-docs.ts";
import { callStellarOrg } from "./stellar-org.ts";
import { errResult, type AdapterEnv, type AdapterResult, type FetchLike } from "./types.ts";

export async function callService(
  entry: CatalogEntry,
  args: Record<string, unknown>,
  env: AdapterEnv,
  fetchImpl?: FetchLike
): Promise<AdapterResult> {
  switch (entry.service) {
    case "lumenloop":
      return callLumenloop(entry, args, env, fetchImpl);
    case "scout":
      return callScout(entry, args, env, fetchImpl);
    case "stellarDocs":
      return callStellarDocs(entry, args, env, fetchImpl);
    case "stellarOrg":
      return callStellarOrg(entry, args, fetchImpl);
    default:
      return errResult({
        service: entry.service,
        kind: "error",
        message: `no adapter for service "${entry.service}" (entry ${entry.id}) — skills are read via codemode.skill.read, not called`
      });
  }
}
