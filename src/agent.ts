// The agent boundary. Sandcastle's agent provider sits behind this interface in production.
// Tests use FakeAgent, which returns scripted results.

export type RunKind = "implement" | "review" | "fix" | "conflict";

export interface InlineComment {
  path: string;
  line: number;
  body: string;
}

export interface RunResult {
  output: string[]; // raw stream-json lines
  commits: number;
  needsInfo?: string;
  timedOut?: boolean;
  errorExit?: boolean; // Claude, or Sandcastle around it, exited with an error
  summary?: string; // what a review or conflict run reports
  inline?: InlineComment[]; // a review run's inline comments
}

export interface AgentProvider {
  // onSession is called as soon as Claude's session ID is known, so that it survives a run that never returns.
  run(
    issueNumber: number,
    workingCopy: string,
    kind?: RunKind,
    resume?: string,
    onSession?: (sessionId: string) => Promise<void>,
  ): Promise<RunResult>;
}
