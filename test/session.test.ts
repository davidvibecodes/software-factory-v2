import { describe, expect, it } from "vitest";
import { cutOutput, finishedOutput, rateLimitEvent, usageLimitOutput } from "../src/fake-output.js";
import { interrupt } from "../src/interrupt.js";
import { MERGE_LOCK_REF } from "../src/merge-lock.js";
import { describeClaim, releaseClaim } from "../src/release.js";
import { DID, laptop, queued } from "./session-harness.js";
import type { RunResult } from "../src/agent.js";

const LIMIT: RunResult = { output: usageLimitOutput(), commits: 0 };
const CUT: RunResult = { output: cutOutput(), commits: 0 };
const REVIEW: RunResult = { output: finishedOutput("agent-2"), commits: 0 };
const kinds = (h: ReturnType<typeof laptop>) => h.agent.runs.map((r) => r.kind);

describe("session", () => {
  it("drains the queue and ends", async () => {
    const h = laptop([DID, REVIEW, DID, REVIEW], [queued(3), queued(4)]);
    const report = await h.start();
    expect(report.stopped).toBe("the queue is drained");
    expect(report.issues.map((i) => [i.number, i.outcome])).toEqual([[3, "merged"], [4, "merged"]]);
    expect(h.state.value.guard).toBeUndefined();
  });

  it("moves an issue without the contract to needs-info and carries on", async () => {
    const h = laptop([DID, REVIEW], [{ ...queued(2), body: "text" }, queued(3)]);
    await h.start();
    expect((await h.gh.getIssue(2)).labels).toEqual(["needs-info"]);
    expect((await h.gh.getIssue(3)).labels).toEqual([]);
  });

  it("refuses a second live session on the same laptop, and reclaims a dead one's guard", async () => {
    const h = laptop([], []);
    h.state.value.guard = { pid: 999, bootId: "boot-1" };
    h.host.alive.add(999);
    await expect(h.start()).rejects.toThrow("already running");
    h.host.boot = "boot-2";
    await expect(h.start()).resolves.toBeDefined();
  });

  it("stops claiming at 85% weekly use, after finishing the issue in hand", async () => {
    const used: RunResult = { output: [rateLimitEvent("allowed", "seven_day", 0.85), ...finishedOutput()], commits: 1 };
    const h = laptop([used, REVIEW], [queued(3), queued(4)]);
    const report = await h.start();
    expect(report.stopped).toMatch(/weekly/);
    expect(report.issues).toHaveLength(1);
    expect((await h.gh.getIssue(4)).assignees).toEqual([]);
  });
});

describe("interruptions", () => {
  it("releases the claim, keeps saved work and ends the session", async () => {
    const h = laptop([LIMIT], [queued(3), queued(4)]);
    const report = await h.start();
    expect(report.stopped).toMatch(/usage limit/);
    const issue = await h.gh.getIssue(3);
    expect(issue.labels).toEqual(["ready-for-agent"]);
    expect(issue.assignees).toEqual([]);
    expect(h.gh.refs.size).toBe(0);
    expect(h.ws.removed).toBe(false);
    expect((await h.gh.getIssue(4)).assignees).toEqual([]);
  });

  it("releases the merge lock too", async () => {
    const h = laptop([DID, REVIEW, CUT]);
    h.ws.conflicts = [true];
    await h.start();
    expect(h.gh.refs.has(MERGE_LOCK_REF)).toBe(false);
    expect(h.gh.refs.size).toBe(0);
  });

  it("treats a runner error as an interruption", async () => {
    const h = laptop([]); // the fake agent throws
    const report = await h.start();
    expect(report.stopped).toMatch(/error/);
    expect(h.gh.refs.size).toBe(0);
  });

  it("sends the third counted interruption to ready-for-human", async () => {
    const h = laptop([CUT, CUT, CUT]);
    await h.start();
    await h.start();
    expect((await h.gh.getIssue(3)).labels).toEqual(["ready-for-agent"]);
    await h.start();
    expect((await h.gh.getIssue(3)).labels).toEqual(["ready-for-human", "agent:blocked"]);
  });

  it("never counts usage limits", async () => {
    const h = laptop([LIMIT, LIMIT, LIMIT, LIMIT]);
    for (let i = 0; i < 4; i++) await h.start();
    expect((await h.gh.getIssue(3)).labels).toEqual(["ready-for-agent"]);
  });

  it("releases without counting when the default branch is red", async () => {
    const h = laptop([]);
    h.ws.setupResult = "red";
    for (let i = 0; i < 4; i++) expect((await h.start()).stopped).toMatch(/default branch/);
    expect((await h.gh.getIssue(3)).labels).toEqual(["ready-for-agent"]);
  });

  it("uses no fix attempt when the fix run is interrupted", async () => {
    const h = laptop([DID, REVIEW, CUT, DID]);
    h.ws.checks = ["red", "red"];
    await h.start();
    await h.start();
    expect(kinds(h)).toEqual(["implement", "review", "fix", "fix"]);
    expect((await h.gh.getIssue(3)).labels).toEqual([]);
  });
});

describe("resume", () => {
  it("resumes the same agent session in the same working copy, without repeating finished steps", async () => {
    const h = laptop([DID, { output: cutOutput("agent-9"), commits: 0 }, REVIEW]);
    await h.start();
    await h.start();
    expect(kinds(h)).toEqual(["implement", "review", "review"]);
    expect(h.agent.runs[2]).toMatchObject({ resume: "agent-9", workingCopy: "/wc/3" });
    expect(h.ws.creations).toBe(1);
  });

  it("takes the released issue first when nothing about it changed, ignoring factory comments", async () => {
    const h = laptop([LIMIT, DID, REVIEW, DID, REVIEW], [queued(5)]);
    await h.start();
    h.gh.add(queued(2));
    await h.gh.comment(5, "<!-- software-factory --> a note");
    const report = await h.start();
    expect(report.issues.map((i) => i.number)).toEqual([5, 2]);
  });

  it("starts clean, closing the factory's draft, when the issue's text changed", async () => {
    const h = laptop([DID, REVIEW, CUT, DID, REVIEW]);
    h.ws.conflicts = [true];
    await h.start();
    h.gh.personEdit(3, (i) => (i.body += "\nmore"));
    // The factory's own draft says it closes the issue; that must not get the issue skipped.
    h.gh.writerPrs = [{ issue: 3, branch: "factory/david/issue-3" }];
    await h.start();
    expect(h.gh.closedPrs).toEqual([100]);
    expect(h.ws.creations).toBe(2);
    expect(h.agent.runs[3]).toMatchObject({ kind: "implement", resume: undefined });
  });

  it("starts clean when resuming fails", async () => {
    const h = laptop([CUT, { output: [], commits: 0 }, DID, REVIEW]);
    await h.start();
    const report = await h.start();
    expect(report.issues[0].outcome).toBe("merged");
    expect(h.agent.runs.map((r) => r.resume)).toEqual([undefined, "agent-1", undefined, undefined]);
  });
});

describe("recovery", () => {
  // A session that died holding issue 3: GitHub could not be reached to release it.
  async function died() {
    const h = laptop([CUT]);
    const deleteRef = h.gh.deleteRefIfMatches.bind(h.gh);
    h.gh.deleteRefIfMatches = async () => {
      throw new Error("network down");
    };
    await h.start();
    h.gh.deleteRefIfMatches = deleteRef;
    expect(h.gh.refs.size).toBe(1);
    return h;
  }

  it("stops leftover processes, removes stale git locks and releases at the next start", async () => {
    const h = await died();
    h.host.cleanups.length = 0; // the dead session's own run cleanup
    await h.start({ maxIssues: 0 });
    expect(h.host.cleanups).toEqual(["processes", "git-locks"]);
    expect(h.gh.refs.size).toBe(0);
    expect((await h.gh.getIssue(3)).labels).toEqual(["ready-for-agent"]);
  });

  it("leaves a claim that is not this laptop's alone", async () => {
    const h = laptop([], [queued(3)]);
    h.gh.refs.set("refs/factory/claims/3", "someone-else");
    await h.start();
    expect(h.gh.refs.get("refs/factory/claims/3")).toBe("someone-else");
  });
});

describe("manual release", () => {
  async function held() {
    const h = laptop([], [{ ...queued(3), labels: ["agent:implement"], assignees: ["ana"] }]);
    const sha = await h.gh.createClaimCommit({ founder: "ana", laptop: "laptop-b", sessionId: "s", since: 5 });
    h.gh.refs.set("refs/factory/claims/3", sha);
    await h.gh.createDraftPr("factory/ana/issue-3", "t", "Closes #3");
    return h;
  }

  it("shows the holder and does nothing without a yes", async () => {
    const h = await held();
    expect(await describeClaim(h.gh, 3)).toMatchObject({ founder: "ana", laptop: "laptop-b", since: 5, pr: 100 });
    expect(await releaseClaim(h.deps, { issueNumber: 3 }, async () => false)).toBe("declined");
    expect(h.gh.refs.size).toBe(1);
  });

  it("closes the draft, keeps its branch, deletes the claim and requeues on a yes", async () => {
    const h = await held();
    expect(await releaseClaim(h.deps, { issueNumber: 3 }, async () => true)).toBe("released");
    expect(h.gh.closedPrs).toEqual([100]);
    expect(h.gh.deletedBranches).toEqual([]);
    expect(h.gh.refs.size).toBe(0);
    expect(await h.gh.getIssue(3)).toMatchObject({ labels: ["ready-for-agent"], assignees: [] });
  });

  it("refuses while a live session on this laptop holds the claim", async () => {
    const h = await held();
    h.state.value.guard = { pid: 999, bootId: "boot-1" };
    h.host.alive.add(999);
    h.state.value.issues[3] = {
      claimSha: h.gh.refs.get("refs/factory/claims/3"),
      textHash: "",
      interruptions: 0,
    };
    expect(await releaseClaim(h.deps, { issueNumber: 3 }, async () => true)).toBe("held-by-live-session");
  });
});

describe("a Claude error exit", () => {
  it("is an interruption even when a result event was written", async () => {
    const h = laptop([{ output: finishedOutput(), commits: 1, errorExit: true }]);
    expect((await h.start()).stopped).toMatch(/error/);
  });
});

describe("someone else's pull request", () => {
  it("still gets a saved issue skipped", async () => {
    const h = laptop([CUT]);
    await h.start();
    h.gh.personEdit(3, (i) => (i.body += "\nmore"));
    h.gh.writerPrs = [{ issue: 3, branch: "ana/fix" }];
    expect((await h.start()).issues[0].outcome).toBe("skipped");
  });
});

describe("founder stop", () => {
  it("is never counted against the issue", async () => {
    const h = laptop([], [{ ...queued(3), labels: ["agent:implement"], assignees: ["david"] }]);
    h.gh.refs.set("refs/factory/claims/3", "mine");
    h.state.value.issues[3] = { claimSha: "mine", founder: "david", textHash: "", interruptions: 2 };
    await interrupt(h.deps, 3, "founder-stop");
    expect((await h.gh.getIssue(3)).labels).toEqual(["ready-for-agent"]);
    expect(h.state.value.issues[3].interruptions).toBe(2);
  });
});

describe("approval", () => {
  // The first session builds the issue and parks it: nothing is approved yet.
  async function parked() {
    const h = laptop([DID, REVIEW]);
    h.gh.autoApprove = false;
    await h.start();
    return h;
  }

  it("parks an issue awaiting review, keeps its draft and assignee, and does not requeue it", async () => {
    const h = await parked();
    const issue = await h.gh.getIssue(3);
    expect(issue.labels).toEqual(["awaiting-review"]);
    expect(issue.assignees).toEqual(["david"]);
    expect(h.gh.refs.size).toBe(0);
    expect(h.gh.pullRequests).toHaveLength(1);
    expect(h.state.value.issues[3]).toBeUndefined();
    expect(h.ws.removed).toBe(true);
  });

  it("merges the approved pull request in a later session, from a fresh working copy", async () => {
    const h = await parked();
    h.gh.approve(100);
    const report = await h.start({ maxIssues: 1 });
    expect(report.issues.map((i) => [i.number, i.outcome])).toEqual([[3, "merged"]]);
    expect(h.gh.merged.map((m) => m.pr)).toEqual([100]);
    expect(h.gh.deletedBranches).toEqual(["factory/david/issue-3"]);
    expect((await h.gh.getIssue(3)).labels).toEqual([]);
    expect(h.gh.refs.size).toBe(0);
  });

  it("a monitor keeps checking, and merges nothing, until approval comes", async () => {
    const h = await parked();
    const until = h.clock.now() + 30 * 60_000;
    const report = await h.start({ watch: true, cycleMs: 10 * 60_000, stopRequested: async () => h.clock.now() >= until });
    expect(report.stopped).toBe("stopped by the founder");
    expect(h.gh.merged).toEqual([]);
    expect((await h.gh.getIssue(3)).labels).toEqual(["awaiting-review"]);
  });

  it("sends an interrupted merge-only pass back to waiting, without requeuing or counting it", async () => {
    const h = laptop([DID, REVIEW, CUT]);
    h.gh.autoApprove = false;
    await h.start();
    h.gh.approve(100);
    h.ws.conflicts = [true];
    const report = await h.start();
    expect(report.issues[0].outcome).toBe("interrupted");
    const issue = await h.gh.getIssue(3);
    expect(issue.labels).toEqual(["awaiting-review"]);
    expect(issue.assignees).toEqual(["david"]);
    expect(h.gh.refs.size).toBe(0);
    expect(h.state.value.issues[3]?.interruptions ?? 0).toBe(0);
  });

  it("hands an approved issue to a human when its pull request was closed", async () => {
    const h = await parked();
    await h.gh.closePr(100);
    const report = await h.start();
    expect(report.issues.map((i) => i.outcome)).toEqual(["ready-for-human"]);
    expect((await h.gh.getIssue(3)).labels).toEqual(["ready-for-human", "agent:blocked"]);
  });
});

describe("review findings", () => {
  it("keeps the agent session ID even when the run never returns", async () => {
    const h = laptop([]);
    h.deps.agent = {
      run: async (_n, _wc, _kind, _resume, onSession) => {
        await onSession!("agent-7");
        expect(h.state.value.issues[3].progress!.interrupted).toEqual({ kind: "implement", sessionId: "agent-7" });
        throw new Error("killed");
      },
    };
    await h.start();
    expect(h.state.value.issues[3].progress!.interrupted?.sessionId).toBe("agent-7");
  });

  it("resumes an interrupted conflict run without checking the half-merged copy", async () => {
    const h = laptop([DID, REVIEW, CUT, DID]);
    h.ws.conflicts = [true];
    await h.start();
    h.agent.onRun = async () => void (h.ws.unresolved = false);
    const report = await h.start();
    expect(kinds(h)).toEqual(["implement", "review", "conflict", "conflict"]);
    expect(report.issues[0].outcome).toBe("merged");
  });

  it("does not resume an issue whose blocker was closed as not planned", async () => {
    const h = laptop([LIMIT], [{ ...queued(3), blockedBy: [1] }, { ...queued(1), labels: [], state: "closed", stateReason: "completed" }]);
    await h.start();
    h.gh.personEdit(1, (i) => (i.stateReason = "not_planned"));
    await h.start();
    expect(h.agent.runs).toHaveLength(1);
  });

  it("still reports when GitHub fails between issues", async () => {
    const h = laptop([DID, REVIEW]);
    const saved: string[] = [];
    h.deps.saveReport = async (text) => void saved.push(text);
    const list = h.gh.listIssues.bind(h.gh);
    h.gh.listIssues = async () => {
      if (h.gh.merged.length) throw new Error("GitHub is down");
      return list();
    };
    const report = await h.start();
    expect(report.stopped).toContain("GitHub is down");
    expect(saved[0]).toContain("#3: merged");
    expect(h.state.value.guard).toBeUndefined();
  });
});
