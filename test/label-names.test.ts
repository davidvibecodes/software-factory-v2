import { describe, expect, it } from "vitest";
import { FakeGitHub } from "../src/fake-github.js";
import { withLabelNames } from "../src/label-names.js";
import { queued } from "./session-harness.js";

describe("a target's own label names", () => {
  it("are what GitHub sees, while the runner sees the usual ones", async () => {
    const real = new FakeGitHub([{ ...queued(1), labels: ["bot-ready", "bug"] }]);
    const gh = withLabelNames(real, { "ready-for-agent": "bot-ready", "needs-info": "question" });
    expect((await gh.getIssue(1)).labels).toEqual(["ready-for-agent", "bug"]);
    expect((await gh.listIssues())[0].labels).toEqual(["ready-for-agent", "bug"]);
    await gh.setLabels(1, ["needs-info"], ["ready-for-agent"]);
    expect((await real.getIssue(1)).labels).toEqual(["bug", "question"]);
  });
});
