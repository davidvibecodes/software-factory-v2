import { describe, expect, it } from "vitest";
import { FakeGitHub } from "../src/fake-github.js";
import { claimIssue, parseBlockedBy, selectNextIssue } from "../src/claim.js";
import type { Issue } from "../src/github.js";

const BRIEF = { author: "david", authorPermission: "write" as const, body: "## Agent Brief\nDo it." };
const body = (extra = "") =>
  `## What to build\nx\n\n## Acceptance criteria\n- y\n\n## Seams\n- z\n${extra}`;
const issue = (number: number, extra: Partial<Issue> = {}): Issue => ({
  number,
  body: body(),
  state: "open",
  stateReason: null,
  labels: ["ready-for-agent"],
  assignees: [],
  authorPermission: "write",
  blockedBy: [],
  comments: [BRIEF],
  ...extra,
});
const none = new Set<number>();

describe("parseBlockedBy", () => {
  it("reads numbers under a Blocked by section only", () => {
    const b = "## Seams\n#9\n\n## Blocked by\n- #4\n- #7\n\n## Notes\n#99";
    expect(parseBlockedBy(b)).toEqual([4, 7]);
  });
});

describe("selectNextIssue", () => {
  it("takes the lowest-numbered claimable issue", async () => {
    const gh = new FakeGitHub([issue(8), issue(3)]);
    const r = await selectNextIssue(gh, { closedByOpenWriterPr: none });
    expect(r.kind === "claimable" && r.issue.number).toBe(3);
  });

  it("skips an issue that already has an assignee", async () => {
    const gh = new FakeGitHub([issue(2, { assignees: ["ana"] })]);
    expect((await selectNextIssue(gh, { closedByOpenWriterPr: none })).kind).toBe("none");
  });

  it("sends an issue without the contract to needs-info", async () => {
    const gh = new FakeGitHub([issue(5, { body: "just text" })]);
    const r = await selectNextIssue(gh, { closedByOpenWriterPr: none });
    expect(r.kind === "needs-info" && r.reason).toMatch(/missing/);
  });

  it("requires the agent brief to come from a writer", async () => {
    const gh = new FakeGitHub([issue(5, { comments: [{ ...BRIEF, authorPermission: "read" }] })]);
    const r = await selectNextIssue(gh, { closedByOpenWriterPr: none });
    expect(r.kind === "needs-info" && r.reason).toMatch(/Agent Brief/);
  });

  it("rejects an issue whose author has no write access", async () => {
    const gh = new FakeGitHub([issue(5, { authorPermission: "read" })]);
    const r = await selectNextIssue(gh, { closedByOpenWriterPr: none });
    expect(r.kind === "needs-info" && r.reason).toMatch(/write access/);
  });

  it("leaves a parent with open sub-issues alone and takes the next", async () => {
    const gh = new FakeGitHub([issue(1, { openSubIssues: 2 }), issue(2)]);
    const r = await selectNextIssue(gh, { closedByOpenWriterPr: none });
    expect(r.kind === "claimable" && r.issue.number).toBe(2);
  });

  it("waits behind an open blocker", async () => {
    const gh = new FakeGitHub([issue(1), issue(2, { blockedBy: [1] })]);
    const r = await selectNextIssue(gh, { closedByOpenWriterPr: none });
    expect(r.kind === "claimable" && r.issue.number).toBe(1);
  });

  it("keeps an issue blocked when its blocker was closed as not planned", async () => {
    const gh = new FakeGitHub([
      issue(1, { state: "closed", stateReason: "not_planned" }),
      issue(2, { blockedBy: [1] }),
    ]);
    const r = await selectNextIssue(gh, { closedByOpenWriterPr: none });
    expect(r.kind === "skipped" && r.reason).toMatch(/not planned/);
  });

  it("sends an issue with an unreadable blocker to needs-info", async () => {
    const gh = new FakeGitHub([issue(2, { body: body("\n## Blocked by\n- #77\n") })]);
    const r = await selectNextIssue(gh, { closedByOpenWriterPr: none });
    expect(r.kind === "needs-info" && r.reason).toMatch(/#77 cannot be read/);
  });

  it("skips an issue an open writer pull request already closes", async () => {
    const gh = new FakeGitHub([issue(4)]);
    const r = await selectNextIssue(gh, { closedByOpenWriterPr: new Set([4]) });
    expect(r.kind === "skipped" && r.reason).toMatch(/pull request/);
  });
});

describe("claimIssue", () => {
  it("claims, labels and assigns the founder", async () => {
    const gh = new FakeGitHub([issue(3)]);
    const r = await claimIssue(gh, await gh.getIssue(3), "david", "sha1");
    expect(r).toBe("claimed");
    const after = await gh.getIssue(3);
    expect(after.assignees).toEqual(["david"]);
    expect(after.labels).toEqual(["agent:implement"]);
    expect(gh.refs.get("refs/factory/claims/3")).toBe("sha1");
  });

  it("gives exactly one winner when two founders race for one issue", async () => {
    const gh = new FakeGitHub([issue(3)]);
    const snap = await gh.getIssue(3);
    const first = await claimIssue(gh, snap, "david", "sha-a");
    const second = await claimIssue(gh, snap, "ana", "sha-b");
    expect([first, second]).toEqual(["claimed", "lost"]);
  });

  it("backs off and deletes the lock when a person changed the claim", async () => {
    const gh = new FakeGitHub([issue(3)]);
    const snap = await gh.getIssue(3);
    // A person removes the agent label between the runner's write and its re-read.
    const original = gh.setLabels.bind(gh);
    gh.setLabels = async (n, add, remove) => {
      await original(n, add, remove);
      gh.personEdit(n, (i) => (i.labels = ["ready-for-agent"]));
    };
    expect(await claimIssue(gh, snap, "david", "sha")).toBe("backed-off");
    expect(gh.refs.has("refs/factory/claims/3")).toBe(false);
  });
});
