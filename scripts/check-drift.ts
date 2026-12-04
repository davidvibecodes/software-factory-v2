// Compares this repo's copies, and the committed snapshot, with a checkout of the design repo's main.
// Usage: npm run check:drift -- <design-checkout> [--update]   (--update refreshes the snapshot)
import { cpSync, rmSync } from "node:fs";
import { readTree } from "../src/drift-tree.js";
import { driftedFiles } from "../src/drift.js";

const [design, flag] = process.argv.slice(2);
const upstream = design ? readTree(design) : {};
if (!Object.keys(upstream).length) {
  console.error("usage: npm run check:drift -- <design-checkout> [--update]");
  process.exit(2);
}
if (flag === "--update") {
  rmSync("test/fixtures/design", { recursive: true, force: true });
  for (const path of Object.keys(upstream)) cpSync(`${design}/${path}`, `test/fixtures/design/${path}`);
}
let failed = false;
for (const [name, root] of [["copy", "."], ["snapshot", "test/fixtures/design"]]) {
  for (const path of driftedFiles(readTree(root), upstream)) {
    console.error(`drifted from the design repo (${name}): ${path}`);
    failed = true;
  }
}
process.exit(failed ? 1 : 0);
