// The agent boundary. Sandcastle's agent provider sits behind this interface in production.
// Tests use FakeAgent, which returns scripted results.

export type RunKind = "implement" | "review" | "fix" | "conflict";

export interface InlineComment {
  path: string;
  line: number;
  body: string;
}

export interface RunResult {
  finished: boolean;
  commits: number;
  needsInfo?: string;
  timedOut?: boolean;
  summary?: string; // what a review or conflict run reports
  inline?: InlineComment[]; // a review run's inline comments
}

export interface AgentProvider {
  run(issueNumber: number, workingCopy: string, kind?: RunKind): Promise<RunResult>;
}
