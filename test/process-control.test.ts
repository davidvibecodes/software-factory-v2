import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { FakeClock } from "../src/fake-clock.js";
import { stopTagged, type ProcessList } from "../src/processes.js";
import { installSignalHandlers } from "../src/signals.js";

function fakeProcesses(procs: { pid: number; tag?: string; stubborn?: boolean; immortal?: boolean }[]) {
  const live = [...procs];
  const signals: string[] = [];
  const list: ProcessList = {
    list: async () => live.map(({ pid, tag }) => ({ pid, tag })),
    kill: async (pid, signal) => {
      signals.push(`${signal} ${pid}`);
      const p = live.find((x) => x.pid === pid)!;
      if (p.immortal || (p.stubborn && signal === "SIGTERM")) return;
      live.splice(live.indexOf(p), 1);
    },
  };
  return { list, live, signals };
}

describe("stopping tagged processes", () => {
  it("stops only this tag's processes, forcing the ones that ignore the first signal", async () => {
    const f = fakeProcesses([{ pid: 1, tag: "t" }, { pid: 2, tag: "t", stubborn: true }, { pid: 3, tag: "other" }, { pid: 4 }]);
    await stopTagged(f.list, "t", new FakeClock());
    expect(f.live.map((p) => p.pid)).toEqual([3, 4]);
    expect(f.signals).toEqual(["SIGTERM 1", "SIGTERM 2", "SIGKILL 2"]);
  });

  it("fails loudly if a tagged process survives", async () => {
    const f = fakeProcesses([{ pid: 7, tag: "t", immortal: true }]);
    await expect(stopTagged(f.list, "t", new FakeClock())).rejects.toThrow("7");
  });
});

describe("signal handlers", () => {
  it.each([["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]])("releases before exiting on %s, once", (signal, code) => {
    const proc = new EventEmitter();
    const events: string[] = [];
    installSignalHandlers(proc, () => events.push("release"), (c) => events.push(`exit ${c}`));
    proc.emit(signal);
    proc.emit(signal);
    expect(events).toEqual(["release", `exit ${code}`]);
  });

  it("still exits when the release fails, leaving recovery to the next start", () => {
    const proc = new EventEmitter();
    const codes: number[] = [];
    installSignalHandlers(proc, () => { throw new Error("offline"); }, (c) => codes.push(c));
    proc.emit("SIGINT");
    expect(codes).toEqual([130]);
  });
});
