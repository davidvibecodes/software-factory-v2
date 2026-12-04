import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Tree } from "./drift.js";

// The files the drift check compares, read from a repository or a snapshot of one.
export function readTree(root: string): Tree {
  const adr = join(root, "docs/adr");
  const paths = ["GLOSSARY.md", ...(existsSync(adr) ? readdirSync(adr).map((n) => `docs/adr/${n}`) : [])];
  return Object.fromEntries(
    paths.filter((p) => existsSync(join(root, p))).map((p) => [p, readFileSync(join(root, p), "utf8")]),
  );
}
