// The agent boundary. Sandcastle's agent provider sits behind this interface in production.
// Tests use FakeAgent, which returns scripted results.

export type RunKind = "implement" | "review" | "fix" | "conflict";

export interface RunResult {
  finished: boolean;
  commits: number;
  needsInfo?: string;
  timedOut?: boolean;
  summary?: string; // a conflict run's account of what it resolved
}

export interface AgentProvider {
  run(issueNumber: number, workingCopy: string, kind?: RunKind): Promise<RunResult>;
}
