import type { AgentProvider, RunKind, RunResult } from "./agent.js";
import type { Progress } from "./progress.js";
import { readRunOutput } from "./run-output.js";

export type InterruptCause = "usage-limit" | "error" | "founder-stop" | "dead-session";

export type RunStop =
  | { kind: "timeout"; reason: string }
  | { kind: "interrupted"; cause: InterruptCause }
  | { kind: "resume-failed" };

// One agent run, resuming the Claude session an interrupted run of the same kind left behind.
export async function agentRun(
  agent: AgentProvider,
  issueNumber: number,
  workingCopy: string,
  kind: RunKind,
  progress: Progress,
): Promise<{ result: RunResult; stop?: RunStop }> {
  const resume = progress.interrupted?.kind === kind ? progress.interrupted.sessionId : undefined;
  const result = await agent.run(issueNumber, workingCopy, kind, resume);
  progress.commits += result.commits;
  const output = readRunOutput(result.output);

  if (result.timedOut) return { result, stop: { kind: "timeout", reason: `the ${kind} run timed out` } };
  if (output.finished && !result.errorExit) {
    if (resume) delete progress.interrupted;
    return { result };
  }
  // No session at all means the saved one could not be resumed.
  if (resume && !output.sessionId && !output.usageLimit) return { result, stop: { kind: "resume-failed" } };
  if (output.sessionId) progress.interrupted = { kind, sessionId: output.sessionId };
  return { result, stop: { kind: "interrupted", cause: output.usageLimit ? "usage-limit" : "error" } };
}
