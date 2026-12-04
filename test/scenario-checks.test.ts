import { describe, expect, it } from "vitest";
import { findLeftovers, passed, renderScenarioReport, type LeftoverView } from "../scripts/scenario-checks.js";

const clean: LeftoverView = { processes: [], refs: [], labelled: [], workingCopies: [], saved: [] };

describe("findLeftovers", () => {
  it("finds nothing after a clean run", () => {
    expect(findLeftovers(clean)).toEqual([]);
  });

  it("allows the working copy of an issue handed to a human", () => {
    const view = {
      ...clean,
      labelled: [{ issue: 2, labels: ["ready-for-human", "agent:blocked"] }],
      workingCopies: ["issue-2"],
    };
    expect(findLeftovers(view)).toEqual([]);
  });

  it("allows the working copy of saved work waiting to be resumed", () => {
    expect(findLeftovers({ ...clean, saved: [4], workingCopies: ["issue-4"] })).toEqual([]);
  });

  it("names every process, factory ref, agent label and working copy left behind", () => {
    expect(
      findLeftovers({
        processes: [41],
        refs: ["refs/factory/claims/3", "refs/factory/merge-lock"],
        labelled: [{ issue: 3, labels: ["agent:implement", "bug", "agent:blocked"] }],
        workingCopies: ["issue-3"],
        saved: [],
      }),
    ).toEqual([
      "process 41 is still running",
      "ref refs/factory/claims/3 still exists",
      "ref refs/factory/merge-lock still exists",
      "#3 still has agent:implement",
      "working copy issue-3 still exists",
    ]);
  });
});

describe("scenario report", () => {
  const claims = [
    { claim: "a merges", verdict: "VERIFIED" as const },
    { claim: "b | waits", verdict: "UNVERIFIABLE" as const, note: "run ended first\nretry" },
  ];

  it("lists each claim with its verdict", () => {
    const text = renderScenarioReport("Scenario 1", ["o/r"], claims);
    expect(text).toContain("## Scenario 1");
    expect(text).toContain("o/r");
    expect(text).toContain("| a merges | VERIFIED |  |");
    expect(text).toContain("| b \\| waits | UNVERIFIABLE | run ended first retry |");
  });

  it("passes only when every claim is verified", () => {
    expect(passed(claims)).toBe(false);
    expect(passed(claims.slice(0, 1))).toBe(true);
    expect(passed([])).toBe(false);
  });
});
