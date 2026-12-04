import { FakeAgent } from "../src/fake-agent.js";
import { FakeClock } from "../src/fake-clock.js";
import { FakeGitHub } from "../src/fake-github.js";
import { FakeHost, FakeStateStore } from "../src/fake-host.js";
import { finishedOutput } from "../src/fake-output.js";
import { FakeWorkspace } from "../src/fake-workspace.js";
import type { RunResult } from "../src/agent.js";
import type { Issue } from "../src/github.js";
import { runSession, type SessionDeps, type SessionOptions } from "../src/session.js";

export const DID: RunResult = { output: finishedOutput(), commits: 1 };

export const queued = (number: number): Issue => ({
  number,
  body: "## What to build\nx\n\n## Acceptance criteria\n- y\n\n## Seams\n- z\n",
  state: "open",
  stateReason: null,
  labels: ["ready-for-agent"],
  assignees: [],
  authorPermission: "write",
  blockedBy: [],
  comments: [{ author: "david", authorPermission: "write", body: "## Agent Brief\nDo it." }],
});

export function laptop(script: RunResult[] = [], issues: Issue[] = [queued(3)]) {
  const clock = new FakeClock();
  const gh = new FakeGitHub(issues);
  const ws = new FakeWorkspace(gh);
  const agent = new FakeAgent(script);
  const state = new FakeStateStore();
  const host = new FakeHost();
  const deps: SessionDeps = { gh, agent, clock, state, host, workspaceFor: () => ws, redact: (s) => s };
  const start = (options: Partial<SessionOptions> = {}) =>
    runSession(deps, { founder: "david", laptop: "laptop-a", sessionId: "session-a", ...options });
  return { gh, ws, agent, clock, state, host, deps, start };
}
