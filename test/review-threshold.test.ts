import { describe, expect, it } from "vitest";
import type { RunResult } from "../src/agent.js";
import { finishedOutput } from "../src/fake-output.js";
import { DID, laptop } from "./session-harness.js";

const REVIEW: RunResult = { output: finishedOutput("agent-2"), commits: 0 };
const kinds = (h: ReturnType<typeof laptop>) => h.agent.runs.map((r) => r.kind);

describe("review threshold", () => {
  it("skips the review run at the threshold, and merges without one", async () => {
    const h = laptop([DID]);
    h.ws.lines = 400;
    const report = await h.start();
    expect(report.issues.map((i) => [i.number, i.outcome])).toEqual([[3, "merged"]]);
    expect(kinds(h)).toEqual(["implement"]);
  });

  it("runs the review above the threshold", async () => {
    const h = laptop([DID, REVIEW]);
    h.ws.lines = 401;
    const report = await h.start();
    expect(report.issues.map((i) => [i.number, i.outcome])).toEqual([[3, "merged"]]);
    expect(kinds(h)).toEqual(["implement", "review"]);
  });
});
