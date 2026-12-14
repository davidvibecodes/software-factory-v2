import { FakeAgent } from "../src/fake-agent.js";
import { FakeClock } from "../src/fake-clock.js";
import { FakeGitHub } from "../src/fake-github.js";
import { FakeHost, FakeStateStore } from "../src/fake-host.js";
import { finishedOutput } from "../src/fake-output.js";
import { FakeStateRepo } from "../src/fake-state-repo.js";
import { FakeWorkspace } from "../src/fake-workspace.js";
import { stateLedger, type InterruptionLedger } from "../src/interruptions.js";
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

// A laptop of its own. `shared` lets several laptops work on one target: the same GitHub and the same ledger.
export function laptop(
  script: RunResult[] = [],
  issues: Issue[] = [queued(3)],
  shared: { gh?: FakeGitHub; ledger?: InterruptionLedger } = {},
) {
  const clock = new FakeClock();
  const gh = shared.gh ?? new FakeGitHub(issues);
  const ws = new FakeWorkspace(gh);
  const agent = new FakeAgent(script);
  const state = new FakeStateStore();
  const host = new FakeHost();
  const ledger = shared.ledger ?? stateLedger(new FakeStateRepo(), "owner/repo");
  const deps: SessionDeps = { gh, agent, clock, state, host, workspaceFor: () => ws, redact: (s) => s, ledger };
  const start = (options: Partial<SessionOptions> = {}) =>
    runSession(deps, { founder: "david", laptop: "laptop-a", sessionId: "session-a", ...options });
  return { gh, ws, agent, clock, state, host, deps, ledger, start };
}
