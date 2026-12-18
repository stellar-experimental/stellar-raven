import { readFileSync } from "node:fs";
import "../scripts/build-worker-text.mjs";

// Vite's default asset loader does not implement Wrangler Text modules.
export const workerText = {
  name: "worker-text",
  enforce: "pre" as const,
  load(id: string) {
    if (id.includes("/worker-text/") && id.endsWith(".json.txt")) {
      return `export default ${JSON.stringify(readFileSync(id, "utf8"))}`;
    }
  }
};
