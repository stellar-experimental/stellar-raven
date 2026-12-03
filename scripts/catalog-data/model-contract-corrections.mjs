/**
 * Evidence-backed corrections for the model-facing service contracts.
 *
 * Inventory snapshots retain the upstream source data. Both generators apply
 * this one exact-id overlay before they emit a contract for the model.
 */
// Empty while no upstream contract contradicts its live payload. An entry is keyed by exact
// operation id and may replace `description` or `returns`.
const CORRECTIONS = {};

/**
 * Apply the exact upstream corrections that affect a model-facing contract.
 * The caller can supply either a collapsed inputSchema or OpenAPI parameters.
 */
export function applyModelContractCorrection(id, contract) {
  const correction = CORRECTIONS[id];
  if (!correction) return contract;

  const corrected = { ...contract };
  if (correction.description) corrected.description = correction.description;
  if (correction.returns) corrected.returns = correction.returns;
  return corrected;
}
