import { describe, expect, it } from "vitest";
import type { RunResult } from "../src/agent.js";
import { checkSummary } from "../src/check-summary.js";
import { finishedOutput } from "../src/fake-output.js";
import { makeRedactor } from "../src/redact.js";
import { renderPosted, renderReport } from "../src/report.js";
import { DID, laptop } from "./session-harness.js";

const REVIEW: RunResult = { output: finishedOutput("agent-2"), commits: 0 };

const report = {
  stopped: "the queue is drained",
  issues: [{ number: 3, outcome: "merged" as const, dropped: [] }],
  savedWork: [],
  runs: [{ issue: 3, kind: "implement" as const, tokens: 120 }],
  windows: { start: { five_hour: 0.1 }, end: { five_hour: 0.2 } },
};

describe("what GitHub receives", () => {
  it("carries the outcomes and nothing about tokens or usage", () => {
    const posted = renderPosted(report);
    expect(posted).toContain("#3: merged");
    expect(posted).toContain("the queue is drained");
    expect(posted).not.toMatch(/tokens|Usage|120|five_hour/);
  });

  it("keeps the runs and the usage in the saved report", () => {
    const saved = renderReport(report);
    expect(saved).toContain("- #3 implement: 120 tokens");
    expect(saved).toContain("Usage at start: five_hour 10%");
    expect(saved).toContain("Usage at end: five_hour 20%");
  });

  it("is what the session posts, and the saved report is what it saves", async () => {
    const h = laptop([DID, REVIEW]);
    const saved: string[] = [];
    h.deps.saveReport = async (text) => void saved.push(text);
    await h.start();
    const posted = h.gh.comments.find((c) => c.body.includes("Stopped:"))!.body;
    expect(posted).toContain("#3: merged");
    expect(posted).not.toMatch(/tokens|Usage/);
    expect(saved[0]).toContain("tokens");
    expect(saved[0]).toContain("Usage at start");
  });

  it("never carries a secret from the check output", () => {
    const redact = makeRedactor(["sekret-value-42"]);
    const summary = checkSummary("step ok\nTOKEN_X=sekret-value-42\n", redact);
    expect(summary).not.toContain("sekret-value-42");
    expect(summary).toContain("[removed]");
  });
});
