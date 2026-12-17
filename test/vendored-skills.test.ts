import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The skills copy the monitor syncs from the skills repository at the tag in skills.pin (src/real/world.ts, skillsCopy).
// The skills sit at skills/<category>/<name>/SKILL.md inside the copy (src/claude-settings.ts). The copy exists only on a
// laptop that has run `factory onboard`, so the content checks are skipped elsewhere (CI, a fresh clone).
const pin = readFileSync("skills.pin", "utf8").trim();
const copy = join(homedir(), ".software-factory", "skills");
const skills = join(copy, "skills");

describe("skills pin", () => {
  it("pins the tag the skills were vendored from", () => {
    expect(pin).toBe("v58af1d7");
  });
});

describe("skills copy", () => {
  it.skipIf(!existsSync(copy))("is checked out at the pinned tag", () => {
    const tag = execFileSync("git", ["-C", copy, "describe", "--tags", "--exact-match"], { encoding: "utf8" }).trim();
    expect(tag).toBe(pin);
  });

  it.skipIf(!existsSync(skills))("holds all 27 skills, each with a SKILL.md", () => {
    const files = readdirSync(skills, { recursive: true }).map(String).filter((p) => p.endsWith("SKILL.md"));
    expect(files).toHaveLength(27);
  });
});
