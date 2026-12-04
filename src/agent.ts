// The agent boundary. Sandcastle's agent provider sits behind this interface in production.
// Tests use FakeAgent, which returns scripted results.

export interface RunResult {
  finished: boolean;
  commits: number;
  needsInfo?: string;
}

export interface AgentProvider {
  run(issueNumber: number, workingCopy: string): Promise<RunResult>;
}
