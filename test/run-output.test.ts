import { describe, expect, it } from "vitest";
import { cutOutput, finishedOutput, rateLimitEvent, usageLimitOutput } from "../src/fake-output.js";
import { readRunOutput } from "../src/run-output.js";

describe("reading a run's raw output", () => {
  it("counts a run as finished only when the final result event is there", () => {
    expect(readRunOutput(finishedOutput("s1"))).toMatchObject({ finished: true, sessionId: "s1" });
    expect(readRunOutput(cutOutput("s1"))).toMatchObject({ finished: false, sessionId: "s1", usageLimit: false });
    expect(readRunOutput(["not json"])).toMatchObject({ finished: false, sessionId: undefined });
  });

  it("does not count an error result as finished", () => {
    expect(readRunOutput(['{"type":"result","is_error":true}']).finished).toBe(false);
  });

  it("reads a usage limit and the weekly use from rate limit events", () => {
    expect(readRunOutput(usageLimitOutput()).usageLimit).toBe(true);
    expect(readRunOutput([rateLimitEvent("allowed", "seven_day", 0.86)]).weeklyUse).toBe(0.86);
  });
});
