import type { Clock } from "./clock.js";

// Every process a run starts carries the factory's tag, so that none outlives it.
export interface ProcessList {
  list(): Promise<{ pid: number; tag?: string }[]>;
  kill(pid: number, signal: "SIGTERM" | "SIGKILL"): Promise<void>;
}

const GRACE_MS = 5_000;

export async function stopTagged(processes: ProcessList, tag: string, clock: Clock): Promise<void> {
  const tagged = async () => (await processes.list()).filter((p) => p.tag === tag).map((p) => p.pid);
  for (const signal of ["SIGTERM", "SIGKILL"] as const) {
    const pids = await tagged();
    if (!pids.length) return;
    // A process may exit between the listing and the signal.
    for (const pid of pids) await processes.kill(pid, signal).catch(() => {});
    await clock.sleep(GRACE_MS);
  }
  const left = await tagged();
  if (left.length) throw new Error(`factory processes are still running: ${left.join(", ")}`);
}
