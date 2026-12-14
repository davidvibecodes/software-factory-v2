import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The skills copy the monitor syncs from the skills repository at the tag in skills.pin (src/real/world.ts, skillsCopy).
// The skills sit in the copy's own skills folder, next to its .git. The copy exists only on a laptop that has run
// `factory onboard`, so the content check is skipped elsewhere (CI, a fresh clone).
const pin = readFileSync("skills.pin", "utf8").trim();
const copy = join(homedir(), ".software-factory", "skills");
const skills = join(copy, "skills");

describe("skills pin", () => {
  it("pins the tag the skills were vendored from", () => {
    expect(pin).toBe("v58af1d7");
  });
});

describe("skills copy", () => {
  it.skipIf(!existsSync(skills))("holds all 27 skills with the licence and source commit at the pinned tag", () => {
    const names = readdirSync(skills, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
    expect(names).toHaveLength(27);
    for (const name of names) expect(existsSync(join(skills, name, "SKILL.md"))).toBe(true);
    expect(existsSync(join(skills, "LICENSE"))).toBe(true);
    expect(readFileSync(join(skills, "SOURCE"), "utf8")).toContain(pin.replace(/^v/, ""));
  });
});
