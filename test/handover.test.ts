import { describe, expect, it } from "vitest";
import type { RunResult } from "../src/agent.js";
import { selectNextIssue } from "../src/claim.js";
import { cutOutput, finishedOutput } from "../src/fake-output.js";
import { FakeGitHub } from "../src/fake-github.js";
import { handoverComment, pendingHandover } from "../src/handover.js";
import { releaseClaim } from "../src/release.js";
import { textHash } from "../src/session.js";
import { DID, laptop, queued } from "./session-harness.js";

const REVIEW: RunResult = { output: finishedOutput("agent-2"), commits: 0 };
const CUT: RunResult = { output: cutOutput(), commits: 0 };
const HASH = "a".repeat(64);

// Laptop A's run reaches its merge: implement, review, check and draft pull request, then the conflict run is interrupted.
async function interruptedAtMerge() {
  const a = laptop([DID, REVIEW, CUT]);
  a.ws.conflicts = [true];
  await a.start();
  return a;
}

describe("handover", () => {
  it("hands saved work to another founder, who resumes it without repeating the implement run", async () => {
    const a = await interruptedAtMerge();
    expect(await releaseClaim(a.deps, { issueNumber: 3, handover: true }, async () => true)).toBe("handed-over");

    const issue = await a.gh.getIssue(3);
    expect(issue.labels).toEqual(["ready-for-agent"]);
    expect(issue.assignees).toEqual([]);
    expect(pendingHandover(issue)).toEqual({ branch: "factory/david/issue-3", textHash: textHash(issue) });
    expect(a.state.value.issues[3]).toBeUndefined();

    const b = laptop([], [], { gh: a.gh, ledger: a.ledger });
    const report = await b.start({ founder: "ana" });
    expect(report.issues.map((i) => [i.number, i.outcome])).toEqual([[3, "merged"]]);
    expect(b.agent.runs).toEqual([]);
  });

  it("refuses work that has not finished its implement run and check", async () => {
    const h = laptop([CUT]);
    await h.start();
    expect(await releaseClaim(h.deps, { issueNumber: 3, handover: true }, async () => true)).toBe("not-significant");
    expect(pendingHandover(await h.gh.getIssue(3))).toBeNull();
  });

  it("refuses work whose check has not passed", async () => {
    const a = await interruptedAtMerge();
    a.state.value.issues[3]!.progress!.checked = false;
    expect(await releaseClaim(a.deps, { issueNumber: 3, handover: true }, async () => true)).toBe("not-significant");
  });

  it("refuses when there is no draft pull request to hand over", async () => {
    const a = await interruptedAtMerge();
    a.gh.pullRequests.splice(0);
    expect(await releaseClaim(a.deps, { issueNumber: 3, handover: true }, async () => true)).toBe("no-pull-request");
  });

  it("refuses a claim that another laptop holds", async () => {
    const a = await interruptedAtMerge();
    const sha = await a.gh.createClaimCommit({ founder: "ana", laptop: "laptop-b", sessionId: "s", since: 5 });
    a.gh.refs.set("refs/factory/claims/3", sha);
    expect(await releaseClaim(a.deps, { issueNumber: 3, handover: true }, async () => true)).toBe("not-significant");
    expect(a.gh.refs.get("refs/factory/claims/3")).toBe(sha);
  });

  it("does nothing when the founder says no", async () => {
    const a = await interruptedAtMerge();
    expect(await releaseClaim(a.deps, { issueNumber: 3, handover: true }, async () => false)).toBe("declined");
    expect(pendingHandover(await a.gh.getIssue(3))).toBeNull();
    expect(a.state.value.issues[3]?.progress?.checked).toBe(true);
  });
});

describe("a pending handover", () => {
  it("is read from the factory's own comments only", () => {
    const comment = { author: "factory", authorPermission: "write" as const, body: handoverComment("factory/a/issue-3", HASH) };
    expect(pendingHandover({ comments: [comment] })).toEqual({ branch: "factory/a/issue-3", textHash: HASH });
    const quoted = { author: "david", authorPermission: "write" as const, body: `Handed over: saved work is on \`factory/a/issue-3\` for issue text \`${HASH}\`` };
    expect(pendingHandover({ comments: [quoted] })).toBeNull();
  });

  it("keeps the issue out of the queue, so it is never built again from scratch", async () => {
    const handed = { ...queued(3), comments: [{ author: "factory", authorPermission: "write" as const, body: handoverComment("factory/david/issue-3", HASH) }] };
    const gh = new FakeGitHub([handed]);
    expect(await selectNextIssue(gh, { closedByOpenWriterPr: new Set() })).toEqual({ kind: "none" });
  });
});
