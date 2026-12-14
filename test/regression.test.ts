// The regression set for the amendment, from the outside: the claims, locks and copies a run leaves behind.
// Each other item is covered by its own test file: approval rule and approval gate (approval, session), handover
// (handover), the shared interruption count (interruptions), the review threshold (review-threshold) and the lean
// profile's arguments (lean-profile). The fixer's own approval and the lean profile in a real run are checked by hand.
import { describe, expect, it } from "vitest";
import type { RunResult } from "../src/agent.js";
import { finishedOutput } from "../src/fake-output.js";
import { MERGE_LOCK_REF } from "../src/merge-lock.js";
import { DID, laptop, queued } from "./session-harness.js";

const REVIEW: RunResult = { output: finishedOutput("agent-2"), commits: 0 };

describe("regression set", () => {
  it("the approval wait holds no claim and no merge lock", async () => {
    const h = laptop([DID, REVIEW]);
    h.gh.autoApprove = false; // nobody has approved the pull request
    await h.start();
    expect(h.gh.refs.has("refs/factory/claims/3")).toBe(false);
    expect(h.gh.refs.has(MERGE_LOCK_REF)).toBe(false);
    expect((await h.gh.getIssue(3)).labels).toContain("awaiting-review");
  });

  it("the skills copy and the progress copy sync only between runs, never during one", async () => {
    const h = laptop([DID, REVIEW, DID, REVIEW], [queued(3), queued(4)]);
    let running = false;
    const violations: string[] = [];
    let syncs = 0;
    const original = h.agent.run.bind(h.agent);
    h.agent.run = async (...args: Parameters<typeof original>) => {
      running = true;
      try {
        return await original(...args);
      } finally {
        running = false;
      }
    };
    const check = async (): Promise<string[]> => {
      syncs++;
      if (running) violations.push("a copy was synced during a run");
      return [];
    };
    h.deps.copies = { sync: check, syncIfDue: check };
    await h.start();
    expect(violations).toEqual([]);
    expect(syncs).toBeGreaterThanOrEqual(2);
  });
});
