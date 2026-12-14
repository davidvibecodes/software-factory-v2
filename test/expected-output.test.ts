import { describe, expect, it } from "vitest";
import { LOCKED_PATHS } from "../src/locked-content.js";
import type { RunResult } from "../src/agent.js";
import { finishedOutput } from "../src/fake-output.js";
import { DID, laptop } from "./session-harness.js";

const REVIEW: RunResult = { output: finishedOutput("agent-2"), commits: 0 };

describe("expected-output checks", () => {
  it("keeps the fixtures folder unlocked, so an issue can change a fixture", () => {
    expect(LOCKED_PATHS.some((locked) => "tests/fixtures/expected.txt".startsWith(`${locked}/`))).toBe(false);
  });

  it("posts a redacted check summary on the pull request before the merge", async () => {
    // The fake's change is above the review threshold, so the review run follows the implement run.
    const h = laptop([DID, REVIEW]);
    h.ws.checkOutputText = "fixture mismatch in tests/fixtures/expected.txt";
    await h.start();
    const summaries = h.gh.comments.filter((c) => c.body.includes("Check output, redacted"));
    expect(summaries).toEqual([
      { number: 100, body: expect.stringContaining("fixture mismatch in tests/fixtures/expected.txt") },
    ]);
  });
});
