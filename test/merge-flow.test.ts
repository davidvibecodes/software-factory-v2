import { cutOutput } from "../src/fake-output.js";
import { describe, expect, it } from "vitest";
import { acquireMergeLock, LEASE_MS, MERGE_LOCK_REF } from "../src/merge-lock.js";
import { RAN, setup } from "./merge-harness.js";

describe("merge flow", () => {
  it("squash merges, cleans up and releases the claim and merge lock", async () => {
    const { gh, ws, run } = setup();
    expect((await run()).kind).toBe("merged");
    expect(gh.merged).toEqual([{ pr: 10, head: "head-1" }]);
    expect(gh.readyPrs).toEqual([10]);
    expect(gh.deletedBranches).toEqual(["factory/david/issue-3"]);
    expect(ws.removed).toBe(true);
    expect(gh.refs.size).toBe(0);
    expect((await gh.getIssue(3)).labels).toEqual([]);
    // The only comment is the redacted check summary on the pull request.
    expect(gh.events.filter((e) => e.kind === "comment")).toEqual([{ kind: "comment", detail: "#10" }]);
  });
});

const kinds = (agent: { runs: { kind?: string }[] }) => agent.runs.map((r) => r.kind);

async function expectHandedToHuman(gh: ReturnType<typeof setup>["gh"]) {
  const issue = await gh.getIssue(3);
  expect(issue.labels).toEqual(["ready-for-human", "agent:blocked"]);
  expect(issue.assignees).toEqual([]);
  expect(gh.refs.size).toBe(0); // claim and merge lock both gone
  expect(gh.merged).toEqual([]);
  const note = gh.comments.find((c) => c.number === 3)!.body;
  expect(note.startsWith("**Software factory**")).toBe(true);
  expect(note).toContain("<!-- software-factory -->");
}

describe("one merge at a time", () => {
  it("waits for another session's merge lock before touching anything", async () => {
    const { gh, ws, clock, run } = setup();
    const other = await acquireMergeLock(gh, clock, "session-b");
    let mergesWhileHeld = -1;
    clock.every(60_000, async () => {
      if (mergesWhileHeld === -1) mergesWhileHeld = ws.merges;
      await other.release();
    });
    expect((await run()).kind).toBe("merged");
    expect(mergesWhileHeld).toBe(0);
  });
});

describe("fix attempt", () => {
  it("fixes a red check with the lock released, then retakes it and merges", async () => {
    const { gh, ws, agent, run } = setup([RAN]);
    ws.checks = ["red"];
    let lockDuringFix = true;
    agent.onRun = async () => void (lockDuringFix = gh.refs.has(MERGE_LOCK_REF));
    expect((await run()).kind).toBe("merged");
    expect(kinds(agent)).toEqual(["fix"]);
    expect(lockDuringFix).toBe(false);
    expect(ws.merges).toBe(2);
  });

  it("gives one fix attempt for the whole merge flow, then hands the issue to a human", async () => {
    const { gh, agent, run } = setup([RAN]);
    gh.checkScript = ["red", "red"];
    const outcome = await run();
    expect(outcome.kind === "ready-for-human" && outcome.reason).toMatch(/CI stayed red/);
    expect(kinds(agent)).toEqual(["fix"]);
    await expectHandedToHuman(gh);
  });

  it("does not blame the issue when the default branch is red on its own", async () => {
    const { gh, ws, agent, run } = setup();
    ws.checks = ["red"];
    ws.defaultBranchCheck = "red";
    expect((await run()).kind).toBe("default-branch-red");
    expect(agent.runs).toEqual([]);
    expect(gh.refs.has(MERGE_LOCK_REF)).toBe(false);
  });
});

describe("conflicts", () => {
  it("makes one conflict attempt and posts its summary with secrets removed", async () => {
    const { gh, ws, agent, run } = setup([{ ...RAN, summary: "kept both; SECRET" }]);
    ws.conflicts = [true];
    agent.onRun = async () => void (ws.unresolved = false);
    expect((await run()).kind).toBe("merged");
    expect(kinds(agent)).toEqual(["conflict"]);
    expect(gh.comments.filter((c) => !c.body.includes("Check output"))).toEqual([
      { number: 10, body: expect.stringContaining("kept both; ***") },
    ]);
  });

  it("hands over an unresolved conflict", async () => {
    const { gh, ws, run } = setup([RAN]);
    ws.conflicts = [true];
    expect((await run()).kind).toBe("ready-for-human");
    await expectHandedToHuman(gh);
  });
});

describe("passes", () => {
  it("starts another pass when the default branch moves", async () => {
    const { gh, ws, run } = setup();
    gh.baseScript = ["b1", "b2", "b2", "b2"];
    expect((await run()).kind).toBe("merged");
    expect(ws.merges).toBe(2);
  });

  it("stops after three passes", async () => {
    const { gh, ws, run } = setup();
    gh.baseScript = ["b1", "b2", "b3", "b4", "b5", "b6"];
    expect((await run()).kind).toBe("ready-for-human");
    expect(ws.merges).toBe(3);
    await expectHandedToHuman(gh);
  });

  it("starts a new pass when its lease was taken over", async () => {
    const { gh, ws, clock, run } = setup();
    let slept = false;
    ws.onCheck = async () => {
      if (slept) return;
      slept = true;
      clock.jump(LEASE_MS + 1);
      await (await acquireMergeLock(gh, clock, "session-b")).release();
    };
    expect((await run()).kind).toBe("merged");
    expect(ws.merges).toBe(2);
  });
});

describe("stops without merging", () => {
  it("parks the pull request for approval without the merge lock, and merges nothing", async () => {
    const { gh, ws, run } = setup();
    gh.autoApprove = false;
    expect((await run()).kind).toBe("awaiting-review");
    const issue = await gh.getIssue(3);
    expect(issue.labels).toEqual(["awaiting-review"]);
    expect(issue.assignees).toEqual(["david"]);
    expect(gh.refs.size).toBe(0); // claim and merge lock both released
    expect(gh.readyPrs).toEqual([]);
    expect(gh.merged).toEqual([]);
    expect(gh.deletedBranches).toEqual([]);
    expect(ws.removed).toBe(false);
  });

  it("treats a squash refused for approval as a wait as well", async () => {
    const { gh, run } = setup();
    gh.mergeScript = ["approval-required"];
    expect((await run()).kind).toBe("awaiting-review");
    expect((await gh.getIssue(3)).labels).toEqual(["awaiting-review"]);
    expect(gh.refs.size).toBe(0);
  });

  it.each(["push", "squash"])("hands over when someone else changed the branch (%s)", async (at) => {
    const { gh, ws, run } = setup();
    if (at === "push") ws.rejectPush = true;
    else gh.mergeScript = ["head-moved"];
    expect((await run()).kind).toBe("ready-for-human");
    await expectHandedToHuman(gh);
  });

  it("gives CI thirty minutes", async () => {
    const { gh, clock, run } = setup();
    gh.checkScript = Array(100).fill("pending");
    const outcome = await run();
    expect(outcome.kind === "ready-for-human" && outcome.reason).toMatch(/in time/);
    expect(clock.now()).toBe(30 * 60_000);
  });

  it("hands over when nothing is left after restoring locked content, naming what was dropped", async () => {
    const { ws, run } = setup();
    ws.dropped = [".claude/settings.json"];
    ws.changes = false;
    const outcome = await run();
    expect(outcome.kind).toBe("ready-for-human");
    expect(outcome.dropped).toEqual([".claude/settings.json"]);
  });

  it("counts a timed-out run as failed work", async () => {
    const { ws, run } = setup([{ output: cutOutput(), commits: 0, timedOut: true }]);
    ws.checks = ["red"];
    expect((await run()).kind).toBe("ready-for-human");
  });

  it("releases the merge lock and keeps the claim when a run is interrupted", async () => {
    const { gh, ws, run } = setup([{ output: cutOutput(), commits: 0 }]);
    ws.conflicts = [true];
    expect((await run()).kind).toBe("interrupted");
    expect([...gh.refs.keys()]).toEqual(["refs/factory/claims/3"]);
  });
});
