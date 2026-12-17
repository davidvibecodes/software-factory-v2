import { describe, expect, it } from "vitest";
import { runCli, type CliTarget, type CliWorld } from "../src/cli.js";
import { cutOutput, finishedOutput, usageLimitOutput } from "../src/fake-output.js";
import { FakeLaptop, FakeProbes, FakeTarget } from "../src/fake-probes.js";
import { acquireMergeLock } from "../src/merge-lock.js";
import { DID, laptop, queued } from "./session-harness.js";
import { paths, ready } from "./onboarding-harness.js";
import type { RunResult } from "../src/agent.js";
import type { Issue } from "../src/github.js";

const REVIEW: RunResult = { output: finishedOutput("agent-2"), commits: 0 };

function cli(script: RunResult[] = [], issues: Issue[] = [queued(3)]) {
  const h = laptop(script, issues);
  const w = ready();
  const out: string[] = [];
  const answers: string[] = [];
  let stopAt: number | undefined;
  const stops: string[] = [];
  const target: CliTarget = {
    name: "davidvibecodes/software-factory-v2",
    deps: h.deps,
    fs: w.fs,
    probes: w.probes,
    paths,
    target: w.target,
    settings: {},
    requestStop: async () => void (stopAt = h.clock.now()),
    stopRequestedSince: async (since) => stopAt !== undefined && stopAt >= since,
  };
  const asked: (string | undefined)[] = [];
  const world: CliWorld = {
    env: {},
    laptop: "laptop-a",
    newSessionId: () => "session-a",
    print: (line) => void out.push(line),
    ask: async () => answers.shift() ?? "",
    openTarget: async (path) => {
      asked.push(path);
      return path === "/nowhere" ? null : target;
    },
    openLaptop: async () => ({ fs: w.fs, probes: w.probes, paths }),
    stopEverySession: async () => void stops.push("all"),
    onSignals: () => {},
  };
  const factory = (...argv: string[]) => runCli(argv, world);
  return { ...h, w, target, world, out, answers, asked, stops, factory, text: () => out.join("\n") };
}

describe("factory run", () => {
  it("preflights, drains the queue and exits", async () => {
    const c = cli([DID, REVIEW]);
    expect(await c.factory("run", "/repo")).toBe(0);
    expect(c.asked).toEqual(["/repo"]);
    expect((await c.gh.getIssue(3)).labels).toEqual([]);
    expect(c.text()).toContain("the queue is drained");
  });

  it("claims nothing when preflight fails, and prints the fix", async () => {
    const c = cli();
    c.w.probes.env.ANTHROPIC_API_KEY = "k";
    expect(await c.factory("run", "/repo")).toBe(1);
    expect(c.gh.events).toEqual([]);
    expect(c.text()).toContain("unset ANTHROPIC_API_KEY");
  });

  it.each([
    ["the flag", ["--max-issues", "1"], {}, {}],
    ["the project settings", [], { maxIssues: 1 }, { FACTORY_MAX_ISSUES: "5" }],
    ["the machine file", [], {}, { FACTORY_MAX_ISSUES: "1" }],
  ])("takes the issue limit from %s", async (_from, flags, settings, env) => {
    const c = cli([DID, REVIEW], [queued(3), queued(4)]);
    Object.assign(c.target.settings, settings);
    Object.assign(c.world.env, env);
    await c.factory("run", "/repo", ...flags);
    expect(c.text()).toContain("the issue limit was reached");
    expect((await c.gh.getIssue(4)).assignees).toEqual([]);
  });

  it("a monitor stays up while another session holds a claim, takes an issue once it is ready, and stops on request", async () => {
    const others = { ...queued(2), labels: ["agent:implement"], assignees: ["ana"] };
    const c = cli([DID, REVIEW], [others, { ...queued(5), assignees: ["bo"] }]);
    c.clock.every(12 * 60_000, async () => {
      c.gh.personEdit(2, (i) => (i.state = "closed"));
      if (!(await c.gh.listIssues()).some((i) => i.number === 3)) c.gh.add(queued(3));
    });
    c.clock.every(30 * 60_000, async () => void (await c.factory("stop", "/repo")));
    expect(await c.factory("run", "/repo", "--watch")).toBe(0);
    expect(c.gh.merged).toHaveLength(1);
    expect(c.text()).toContain("stopped by the founder");
    expect(c.clock.now()).toBeGreaterThanOrEqual(30 * 60_000);
  });

  it("the monitor command stays up the same way", async () => {
    const c = cli([], []);
    c.clock.every(25 * 60_000, async () => void (await c.factory("stop", "/repo")));
    expect(await c.factory("monitor", "/repo")).toBe(0);
    expect(c.text()).toContain("stopped by the founder");
    expect(c.clock.now()).toBeGreaterThanOrEqual(25 * 60_000);
  });

  it("finishes the issue in hand, merge included, when stop is requested", async () => {
    const c = cli([DID, REVIEW], [queued(3), queued(4)]);
    c.agent.onRun = async () => void (await c.factory("stop", "/repo"));
    await c.factory("run", "/repo");
    expect(c.gh.merged).toHaveLength(1);
    expect((await c.gh.getIssue(4)).assignees).toEqual([]);
    expect(c.text()).toContain("stopped by the founder");
  });

  it("releases without counting when a signal stops the session", async () => {
    const c = cli([], [{ ...queued(3), labels: ["agent:implement"], assignees: ["david"] }]);
    c.gh.refs.set("refs/factory/claims/3", "mine");
    c.state.value.issues[3] = { claimSha: "mine", founder: "david", textHash: "", interruptions: 2 };
    c.state.value.guard = { pid: 1, bootId: "boot-1" };
    expect(await c.factory("release-on-signal", "/repo")).toBe(0);
    expect((await c.gh.getIssue(3)).labels).toEqual(["ready-for-agent"]);
    expect(c.state.value.issues[3].interruptions).toBe(2);
    expect(c.state.value.guard).toBeUndefined();
    expect(c.host.cleanups).toContain("processes");
  });
});

describe("a signal to a session that never started", () => {
  it("leaves the live session's claim alone", async () => {
    const c = cli([], [{ ...queued(3), labels: ["agent:implement"], assignees: ["david"] }]);
    c.gh.refs.set("refs/factory/claims/3", "mine");
    c.state.value.issues[3] = { claimSha: "mine", founder: "david", textHash: "", interruptions: 0 };
    c.state.value.guard = { pid: 1, bootId: "boot-1" };
    await c.factory("release-on-signal", "/repo", "2");
    expect(c.gh.refs.size).toBe(1);
    expect(c.state.value.guard).toBeDefined();
  });
});

describe("a live session on the target", () => {
  it.each(["run", "preflight", "onboard"])("is not disturbed by %s", async (command) => {
    const c = cli();
    c.state.value.guard = { pid: 999, bootId: "boot-1" };
    c.host.alive.add(999);
    expect(await c.factory(command, "/repo")).toBe(1);
    expect(c.w.target.ran).toEqual([]);
    expect(c.w.target.cloned).toBe(false);
    expect(c.text()).toContain("already running");
  });
});

describe("factory stop", () => {
  it("stops every session when run outside any repo", async () => {
    const c = cli();
    await c.factory("stop", "/nowhere");
    expect(c.stops).toEqual(["all"]);
  });
});

describe("factory release", () => {
  async function held() {
    const c = cli([], [{ ...queued(3), labels: ["agent:implement"], assignees: ["ana"] }]);
    c.gh.refs.set("refs/factory/claims/3", await c.gh.createClaimCommit({ founder: "ana", laptop: "laptop-b", sessionId: "s", since: 0 }));
    return c;
  }

  it("shows the holder and asks for a yes", async () => {
    const c = await held();
    c.answers.push("no");
    expect(await c.factory("release", "3")).toBe(1);
    expect(c.text()).toMatch(/ana[\s\S]*laptop-b/);
    expect(c.gh.refs.size).toBe(1);
    c.answers.push("yes");
    expect(await c.factory("release", "3")).toBe(0);
    expect(c.gh.refs.size).toBe(0);
  });

  it("does not ask with --yes", async () => {
    const c = await held();
    expect(await c.factory("release", "3", "--yes")).toBe(0);
    expect(c.gh.refs.size).toBe(0);
  });
});

describe("factory status", () => {
  it("shows the queue, claims, merge lock and saved work, writing nothing", async () => {
    const c = cli([], [queued(4), { ...queued(3), labels: ["agent:implement"], assignees: ["ana"] }]);
    c.gh.refs.set("refs/factory/claims/3", await c.gh.createClaimCommit({ founder: "ana", laptop: "laptop-b", sessionId: "s", since: 0 }));
    await acquireMergeLock(c.gh, c.clock, "session-b");
    c.state.value.issues[7] = { textHash: "", interruptions: 1, progress: { started: true } as never };
    const events = c.gh.events.length;
    expect(await c.factory("status")).toBe(0);
    expect(c.text()).toMatch(/Queue: #4/);
    expect(c.text()).toMatch(/#3: ana on laptop-b/);
    expect(c.text()).toMatch(/Merge lock: session-b/);
    expect(c.text()).toMatch(/Saved work: #7/);
    expect(c.gh.events).toHaveLength(events);
  });
});

describe("factory", () => {
  it("prints usage for an unknown command", async () => {
    const c = cli();
    expect(await c.factory("wat")).toBe(2);
    expect(c.text()).toContain("factory run <repo-path>");
  });
});
