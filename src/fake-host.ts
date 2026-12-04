import type { Host } from "./host.js";
import type { State, StateStore } from "./state.js";

export class FakeHost implements Host {
  readonly pid = 100;
  boot = "boot-1";
  readonly alive = new Set<number>();
  readonly cleanups: string[] = [];

  async bootId() {
    return this.boot;
  }

  async isAlive(pid: number) {
    return this.alive.has(pid);
  }

  async stopTaggedProcesses() {
    this.cleanups.push("processes");
  }

  async removeStaleGitLocks() {
    this.cleanups.push("git-locks");
  }
}

export class FakeStateStore implements StateStore {
  value: State = { issues: {} };

  async read() {
    return structuredClone(this.value);
  }

  async write(state: State) {
    this.value = structuredClone(state);
  }
}
