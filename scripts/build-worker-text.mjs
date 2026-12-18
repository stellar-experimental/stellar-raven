// Compact the canonical JSON only for transport. Keep the evidence files byte-for-byte intact.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { writeFileAtomic } from "./lib/shared.mjs";

const root = join(import.meta.dirname, "..");
const output = join(root, "worker-text");
mkdirSync(output, { recursive: true });
for (const source of [
  "catalog/manifest.json",
  "specs/super-spec.json",
  "src/adapters/stellar-docs-anchors.json"
]) {
  const compact = JSON.stringify(JSON.parse(readFileSync(join(root, source), "utf8")));
  const path = join(output, basename(source) + ".txt");
  if (!existsSync(path) || readFileSync(path, "utf8") !== compact) writeFileAtomic(path, compact);
}
