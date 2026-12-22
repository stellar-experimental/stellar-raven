/** Catalog id helpers; plain-Node importable (`src/catalog/**`). */

/** Segment after the final `.`, ignoring any `#<section>` suffix. */
export function lastIdSegment(id: string): string {
  const base = id.split("#")[0] ?? id;
  const segments = base.split(".");
  return segments[segments.length - 1] ?? id;
}

/**
 * Name that search scores and admits a whole skill on: the last id segment without the `stellar-`
 * prefix every SDF skill name carries since stellar-dev-skill v2.0.0 (stellar/stellar-dev-skill#215).
 * It applies to a skill from any `skills.*` source.
 * The prefix names the publisher, not the topic. Nearly every query says "Stellar", so a scored
 * prefix would admit and boost every skill alike. Ids and exact-id reads keep the full name.
 */
export function routingName(id: string): string {
  const name = lastIdSegment(id);
  return id.startsWith("skills.") && name.startsWith("stellar-") ? name.slice("stellar-".length) : name;
}

/** Legal JS identifier; enforced by `loadManifest` for operation services and names used as sandbox globals. */
export const VALID_IDENT = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/;
