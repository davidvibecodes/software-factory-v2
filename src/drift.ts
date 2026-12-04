// Compares this repo's copies of GLOSSARY.md and docs/adr/ with the design repo's copies.
// The design repo is authoritative. This function only reports differences.

export type Tree = Record<string, string>;

const TRACKED = (path: string): boolean =>
  path === "GLOSSARY.md" || (path.startsWith("docs/adr/") && path.endsWith(".md"));

export function driftedFiles(local: Tree, upstream: Tree): string[] {
  const paths = new Set([...Object.keys(local), ...Object.keys(upstream)].filter(TRACKED));
  const drifted: string[] = [];
  for (const path of [...paths].sort()) {
    if (local[path] !== upstream[path]) drifted.push(path);
  }
  return drifted;
}
