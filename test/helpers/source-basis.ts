import { DEFAULT_MAX_TOKENS, truncateForModel } from "../../src/policy/truncate.ts";
import { sourceBasisShapeFromTruncation, type SourceBasisShape } from "../../src/policy/source-basis.ts";

export function sourceBasisShapeFromValue(value: unknown, maxTokens = DEFAULT_MAX_TOKENS): SourceBasisShape {
  const truncated = truncateForModel(value, maxTokens);
  return sourceBasisShapeFromTruncation(value, truncated);
}
