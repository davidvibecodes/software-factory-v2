import { describe, expect, it } from "vitest";
import type { RunResult } from "../src/agent.js";
import { finishedOutput, rateLimitEvent } from "../src/fake-output.js";
import { DID, laptop, queued } from "./session-harness.js";

const REVIEW: RunResult = { output: finishedOutput("agent-2"), commits: 0 };
// The weekly window reads 60% during the first issue's implement run.
const USED: RunResult = { output: [rateLimitEvent("allowed", "seven_day", 0.6), ...finishedOutput()], commits: 1 };

describe("weekly threshold", () => {
  it("stops claiming at the founder's own threshold, after finishing the issue in hand", async () => {
    const h = laptop([USED, REVIEW], [queued(3), queued(4)]);
    const report = await h.start({ weeklyLimit: 0.5 });
    expect(report.stopped).toBe("the weekly usage window is at 50% or more");
    expect(report.issues).toHaveLength(1);
    expect((await h.gh.getIssue(4)).assignees).toEqual([]);
  });

  it("carries on under a higher threshold", async () => {
    const h = laptop([USED, REVIEW, DID, REVIEW], [queued(3), queued(4)]);
    const report = await h.start({ weeklyLimit: 0.9 });
    expect(report.stopped).toBe("the queue is drained");
    expect(report.issues.map((i) => i.number)).toEqual([3, 4]);
  });

  it("uses 85% when the founder has chosen nothing", async () => {
    const h = laptop([USED, REVIEW, DID, REVIEW], [queued(3), queued(4)]);
    expect((await h.start()).stopped).toBe("the queue is drained");
  });
});
