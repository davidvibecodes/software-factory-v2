import { finishedOutput } from "../src/fake-output.js";
import { describe, expect, it } from "vitest";
import { FakeGitHub } from "../src/fake-github.js";
import { FakeAgent } from "../src/fake-agent.js";
import type { Issue } from "../src/github.js";

const issue = (number: number, extra: Partial<Issue> = {}): Issue => ({
  number,
  body: "",
  state: "open",
  stateReason: null,
  labels: ["ready-for-agent"],
  assignees: [],
  authorPermission: "write",
  blockedBy: [],
  comments: [],
  ...extra,
});

describe("fake GitHub harness", () => {
  it("records label, assignee, comment and lock writes", async () => {
    const gh = new FakeGitHub([issue(1)]);
    await gh.setLabels(1, ["agent:implement"], ["ready-for-agent"]);
    await gh.assign(1, "david");
    await gh.comment(1, "note");
    await gh.createRefIfAbsent("refs/factory/claims/1", "abc");
    expect(gh.events.map((e) => e.kind)).toEqual(["setLabels", "assign", "comment", "createRef"]);
    expect((await gh.getIssue(1)).labels).toEqual(["agent:implement"]);
  });

  it("refuses to create a ref that already exists", async () => {
    const gh = new FakeGitHub();
    expect(await gh.createRefIfAbsent("refs/factory/claims/2", "a")).toBe(true);
    expect(await gh.createRefIfAbsent("refs/factory/claims/2", "b")).toBe(false);
  });

  it("throws for an issue it cannot read", async () => {
    await expect(new FakeGitHub().getIssue(9)).rejects.toThrow("cannot be read");
  });

  it("returns scripted agent results in order and records each run", async () => {
    const agent = new FakeAgent([{ output: finishedOutput(), commits: 1 }]);
    expect(await agent.run(3, "/wc/3")).toEqual({ output: finishedOutput(), commits: 1 });
    expect(agent.runs).toEqual([{ issueNumber: 3, workingCopy: "/wc/3" }]);
    await expect(agent.run(3, "/wc/3")).rejects.toThrow("no scripted result");
  });
});
