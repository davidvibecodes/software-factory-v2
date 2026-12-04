import type { AgentProvider, RunKind, RunResult } from "./agent.js";

// Returns scripted results in order, and records each run it was asked to perform.
export class FakeAgent implements AgentProvider {
  readonly runs: { issueNumber: number; workingCopy: string; kind?: RunKind; resume?: string }[] = [];
  private readonly script: RunResult[];
  // Lets a test change the world as the agent would, while a run is in progress.
  onRun: (kind?: RunKind) => Promise<void> = async () => {};

  constructor(script: RunResult[]) {
    this.script = [...script];
  }

  async run(issueNumber: number, workingCopy: string, kind?: RunKind, resume?: string): Promise<RunResult> {
    this.runs.push({ issueNumber, workingCopy, kind, resume });
    await this.onRun(kind);
    const next = this.script.shift();
    if (!next) throw new Error("FakeAgent has no scripted result left");
    return next;
  }
}
