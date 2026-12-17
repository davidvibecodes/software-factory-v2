import { describe, expect, it } from "vitest";
import type { RunResult } from "../src/agent.js";
import { finishedOutput } from "../src/fake-output.js";
import { MARKER_CYCLE_MS, type Marker, type MarkerState } from "../src/marker.js";
import { DID, laptop, queued } from "./session-harness.js";

const REVIEW: RunResult = { output: finishedOutput("agent-2"), commits: 0 };
const TARGET = "davidvibecodes/software-factory-v2";

// Records every marker written, and whether the marker was removed.
function spyPublisher(fail = false) {
  const written: Marker[] = [];
  const outcome = { released: false };
  const publisher = {
    heartbeat: async (marker: Marker): Promise<boolean> => {
      if (fail) throw new Error("the state repository cannot be reached");
      written.push(marker);
      return true;
    },
    release: async (): Promise<void> => {
      if (fail) throw new Error("the state repository cannot be reached");
      outcome.released = true;
    },
  };
  return { publisher, written, outcome };
}

const states = (written: Marker[]): MarkerState[] => written.map((m) => m.state);

describe("monitor", () => {
  it("stays up with an empty queue, then claims an issue that becomes ready", async () => {
    const waiting = { ...queued(3), labels: [] };
    const h = laptop([DID, REVIEW], [waiting]);
    const off = h.clock.every(2 * MARKER_CYCLE_MS, async () => {
      off();
      await h.gh.setLabels(3, ["ready-for-agent"], []);
    });
    const report = await h.start({ watch: true, stopRequested: async () => h.gh.merged.length > 0 });
    expect(report.stopped).toBe("stopped by the founder");
    expect(report.issues.map((i) => [i.number, i.outcome])).toEqual([[3, "merged"]]);
  });

  it("ends with an empty queue when it is not a monitor", async () => {
    const h = laptop([], []);
    const report = await h.start();
    expect(report.stopped).toBe("the queue is drained");
  });

  it("writes its marker at start, on each change of state and on every cycle, and removes it on a clean exit", async () => {
    const h = laptop([], []);
    const spy = spyPublisher();
    h.deps.presence = { publisher: spy.publisher, target: TARGET, factoryVersion: "0.1.0" };
    const report = await h.start({ watch: true, stopRequested: async () => h.clock.now() >= 3 * MARKER_CYCLE_MS });
    expect(report.stopped).toBe("stopped by the founder");
    expect(spy.written.length).toBeGreaterThanOrEqual(4);
    expect(spy.written.every((m) => m.founder === "david" && m.target === TARGET && m.factoryVersion === "0.1.0")).toBe(
      true,
    );
    expect(spy.written[0].state).toBe("idle");
    expect(spy.outcome.released).toBe(true);
  });

  it("reports claimed while it works on an issue, and idle once the issue is done", async () => {
    const h = laptop([DID, REVIEW], [queued(3)]);
    const spy = spyPublisher();
    h.deps.presence = { publisher: spy.publisher, target: TARGET, factoryVersion: "0.1.0" };
    await h.start();
    expect(states(spy.written)).toContain("claimed");
    expect(states(spy.written).at(-1)).toBe("idle");
    expect(spy.outcome.released).toBe(true);
  });

  it("stops writing its marker once it has exited", async () => {
    const h = laptop([], []);
    const spy = spyPublisher();
    h.deps.presence = { publisher: spy.publisher, target: TARGET, factoryVersion: "0.1.0" };
    await h.start({ watch: true, stopRequested: async () => h.clock.now() >= MARKER_CYCLE_MS });
    const count = spy.written.length;
    await h.clock.sleep(3 * MARKER_CYCLE_MS);
    expect(spy.written.length).toBe(count);
  });

  it("carries on when the marker cannot be written, and says so", async () => {
    const h = laptop([DID, REVIEW], [queued(3)]);
    const lines: string[] = [];
    h.deps.print = (line) => void lines.push(line);
    h.deps.presence = { publisher: spyPublisher(true).publisher, target: TARGET, factoryVersion: "0.1.0" };
    const report = await h.start();
    expect(report.stopped).toBe("the queue is drained");
    expect(report.issues.map((i) => [i.number, i.outcome])).toEqual([[3, "merged"]]);
    expect(lines.join("\n")).toContain("the presence marker was not updated");
  });
});
