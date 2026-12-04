import { finishedOutput } from "../src/fake-output.js";
import { FakeAgent } from "../src/fake-agent.js";
import { FakeClock } from "../src/fake-clock.js";
import { FakeGitHub } from "../src/fake-github.js";
import { FakeWorkspace } from "../src/fake-workspace.js";
import type { RunResult } from "../src/agent.js";
import type { Issue } from "../src/github.js";
import { mergeFlow, type MergeDeps } from "../src/merge-flow.js";

export const RAN: RunResult = { output: finishedOutput(), commits: 1 };

export function setup(script: RunResult[] = []) {
  const issue: Issue = {
    number: 3,
    body: "",
    state: "open",
    stateReason: null,
    labels: ["agent:implement"],
    assignees: ["david"],
    authorPermission: "write",
    blockedBy: [],
    comments: [],
  };
  const clock = new FakeClock();
  const gh = new FakeGitHub([issue]);
  gh.refs.set("refs/factory/claims/3", "claim-sha");
  const ws = new FakeWorkspace(gh);
  const agent = new FakeAgent(script);
  const deps: MergeDeps = { gh, ws, agent, clock, sessionId: "session-a", redact: (s) => s.replaceAll("SECRET", "***") };
  const run = () => mergeFlow(deps, { issueNumber: 3, prNumber: 10, branch: "factory/david/issue-3", workingCopy: "/wc/3" });
  return { gh, ws, agent, clock, deps, run };
}
