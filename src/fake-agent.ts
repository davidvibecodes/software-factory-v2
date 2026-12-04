import type { AgentProvider, RunResult } from "./agent.js";

// Returns scripted results in order, and records each run it was asked to perform.
export class FakeAgent implements AgentProvider {
  readonly runs: { issueNumber: number; workingCopy: string }[] = [];
  private readonly script: RunResult[];

  constructor(script: RunResult[]) {
    this.script = [...script];
  }

  async run(issueNumber: number, workingCopy: string): Promise<RunResult> {
    this.runs.push({ issueNumber, workingCopy });
    const next = this.script.shift();
    if (!next) throw new Error("FakeAgent has no scripted result left");
    return next;
  }
}
