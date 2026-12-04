import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("vendored skills", () => {
  it("holds all 27 skills with the upstream licence and source commit", () => {
    const names = readdirSync("skills", { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
    expect(names).toHaveLength(27);
    for (const name of names) expect(existsSync(`skills/${name}/SKILL.md`)).toBe(true);
    expect(existsSync("skills/LICENSE")).toBe(true);
    expect(readFileSync("skills/SOURCE", "utf8")).toContain("58af1d7");
  });
});
