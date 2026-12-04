import { describe, expect, it } from "vitest";
import { readTree } from "../src/drift-tree.js";
import { driftedFiles } from "../src/drift.js";

describe("driftedFiles", () => {
  it("reports nothing when the copies match", () => {
    const tree = { "GLOSSARY.md": "a", "docs/adr/0001-x.md": "b" };
    expect(driftedFiles(tree, { ...tree })).toEqual([]);
  });

  it("names a file whose content differs", () => {
    const local = { "docs/adr/0001-x.md": "old" };
    const upstream = { "docs/adr/0001-x.md": "new" };
    expect(driftedFiles(local, upstream)).toEqual(["docs/adr/0001-x.md"]);
  });

  it("names a file missing on one side", () => {
    expect(driftedFiles({}, { "GLOSSARY.md": "g" })).toEqual(["GLOSSARY.md"]);
    expect(driftedFiles({ "docs/adr/0002-y.md": "y" }, {})).toEqual(["docs/adr/0002-y.md"]);
  });

  it("ignores files outside GLOSSARY.md and docs/adr", () => {
    expect(driftedFiles({ "README.md": "a" }, { "README.md": "b" })).toEqual([]);
    expect(driftedFiles({ "docs/agents/triage.md": "a" }, {})).toEqual([]);
  });
});

describe("this repo's copies", () => {
  it("match the snapshot of the design repo", () => {
    const snapshot = readTree("test/fixtures/design");
    expect(Object.keys(snapshot).length).toBeGreaterThan(1);
    expect(driftedFiles(readTree("."), snapshot)).toEqual([]);
  });
});
