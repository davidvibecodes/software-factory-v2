import type { AgentProvider, RunKind } from "./agent.js";
import { agentRun as runAgent, type InterruptCause } from "./agent-run.js";
import type { Clock } from "./clock.js";
import { checkSummary } from "./check-summary.js";
import { factoryComment } from "./factory-comment.js";
import type { CheckStatus, GitHubPort } from "./github.js";
import { acquireMergeLock, type MergeLock } from "./merge-lock.js";
import { awaitingReview, claimRef, readyForHuman } from "./outcomes.js";
import { newProgress, type Progress } from "./progress.js";
import type { WorkspacePort } from "./workspace.js";

const MAX_PASSES = 3;
const CI_WAIT_MS = 30 * 60_000;
const CI_POLL_MS = 30_000;

export interface MergeDeps {
  gh: GitHubPort;
  ws: WorkspacePort;
  agent: AgentProvider;
  clock: Clock;
  sessionId: string;
  redact: (text: string) => string;
  ciWaitMs?: number;
}

export interface MergeTarget {
  issueNumber: number;
  prNumber: number;
  branch: string;
  workingCopy: string;
  progress?: Progress;
  save?: () => Promise<void>;
}

// "awaiting-review" has already released the claim. "interrupted" and "default-branch-red" leave it for the caller.
export type MergeOutcome =
  | { kind: "merged"; dropped: string[] }
  | { kind: "ready-for-human"; reason: string; dropped: string[] }
  | { kind: "interrupted"; cause: InterruptCause; dropped: string[] }
  | { kind: "resume-failed"; dropped: string[] }
  | { kind: "default-branch-red"; dropped: string[] }
  | { kind: "awaiting-review"; dropped: string[] };

type Step =
  | { next: "merged" | "default-branch-red" | "new-pass" | "resume-failed" }
  | { next: "awaiting-review" }
  | { next: "interrupted"; cause: InterruptCause }
  | { next: "human"; reason: string }
  | { next: "fix"; what: "check" | "CI" };

const human = (reason: string): Step => ({ next: "human", reason });

export async function mergeFlow(deps: MergeDeps, target: MergeTarget): Promise<MergeOutcome> {
  const { gh, ws } = deps;
  const { issueNumber, prNumber, branch } = target;
  const dropped = new Set<string>();
  const progress = target.progress ?? newProgress();

  const finish = async (): Promise<Step> => {
    for (let pass = 1; pass <= MAX_PASSES; pass++) {
      const budget = { conflictUsed: false };
      for (;;) {
        const lock = await acquireMergeLock(gh, deps.clock, deps.sessionId);
        let step: Step;
        try {
          step = await lockedSteps(lock, budget);
          // The lock is held until the cleanup after a merge is done.
          if (step.next === "merged") await cleanUp();
        } finally {
          await lock.release();
        }
        if (step.next === "new-pass") break;
        if (step.next !== "fix") return step;
        if (progress.mergeFixUsed) return human(`the ${step.what} stayed red after its fix attempt`);
        // The fix runs without the lock; the same pass then takes it again and re-verifies.
        const { stop } = await agentRun("fix");
        if (stop) return stop;
        progress.mergeFixUsed = true;
      }
    }
    return human(`it did not merge in ${MAX_PASSES} passes`);
  };

  const agentRun = async (kind: RunKind): Promise<{ stop?: Step; summary?: string }> => {
    const { result, stop } = await runAgent(deps.agent, issueNumber, target.workingCopy, kind, progress, target.save);
    if (!stop) return { summary: result.summary };
    if (stop.kind === "timeout") return { stop: human(stop.reason) };
    if (stop.kind === "resume-failed") return { stop: { next: "resume-failed" } };
    return { stop: { next: "interrupted", cause: stop.cause } };
  };

  const lockedSteps = async (lock: MergeLock, budget: { conflictUsed: boolean }): Promise<Step> => {
    const merge = await ws.mergeDefaultBranch();
    let summary: string | undefined;
    if (merge.conflicts) {
      if (budget.conflictUsed) return human("a merge conflict could not be resolved");
      budget.conflictUsed = true;
      const result = await agentRun("conflict");
      if (result.stop) return result.stop;
      if (await ws.hasConflicts()) return human("a merge conflict could not be resolved");
      summary = result.summary;
    }
    for (const path of await ws.restoreLocked()) dropped.add(path);
    if (!(await ws.hasChanges())) return human("nothing was left after restoring locked setup content");
    if ((await ws.runCheck()) === "red") return red("check");

    if (!(await lock.renew())) return { next: "new-pass" };
    const head = await ws.pushWithLease();
    if (head === null) return human("someone else changed the issue branch");
    // The check that passed on this head, redacted, so a person can see what it ran.
    await gh.comment(prNumber, factoryComment(checkSummary(ws.lastCheckOutput(), deps.redact)));
    if (summary) await gh.comment(prNumber, factoryComment(`Conflicts resolved:\n\n${deps.redact(summary)}`));

    const ci = await waitForChecks(head);
    if (ci === "red") return red("CI");
    if (ci === "pending") return human("CI did not finish in time");

    if ((await gh.defaultBranchSha()) !== merge.baseSha) return { next: "new-pass" };
    if (!(await lock.renew())) return { next: "new-pass" };
    // Waiting for approval holds no lock and is not a pass: the pull request stays a draft until it is approved.
    if (!(await gh.approved(prNumber))) return { next: "awaiting-review" };
    await gh.markReady(prNumber);
    switch (await gh.squashMerge(prNumber, head)) {
      case "merged":
        return { next: "merged" };
      case "base-moved":
        return { next: "new-pass" };
      case "head-moved":
        return human("someone else changed the issue branch");
      case "approval-required":
        return { next: "awaiting-review" };
    }
  };

  // A default branch that is red on its own is not the issue's fault.
  const red = async (what: "check" | "CI"): Promise<Step> =>
    (await ws.runCheckOnDefaultBranch()) === "red" ? { next: "default-branch-red" } : { next: "fix", what };

  const waitForChecks = async (head: string): Promise<CheckStatus> => {
    const deadline = deps.clock.now() + (deps.ciWaitMs ?? CI_WAIT_MS);
    for (;;) {
      const status = await gh.checkStatus(head);
      if (status !== "pending" || deps.clock.now() >= deadline) return status;
      await deps.clock.sleep(CI_POLL_MS);
    }
  };

  const cleanUp = async (): Promise<void> => {
    await gh.setLabels(issueNumber, [], ["agent:implement", "agent:review", "awaiting-review"]);
    await gh.deleteBranch(branch);
    await ws.remove();
    await gh.deleteRef(claimRef(issueNumber));
  };

  const end = await finish();
  const paths = [...dropped];
  if (end.next === "awaiting-review") {
    await awaitingReview(gh, issueNumber);
    return { kind: "awaiting-review", dropped: paths };
  }
  if (end.next === "human") {
    await readyForHuman(gh, issueNumber, end.reason);
    return { kind: "ready-for-human", reason: end.reason, dropped: paths };
  }
  if (end.next === "interrupted") return { kind: "interrupted", cause: end.cause, dropped: paths };
  return { kind: end.next as "merged" | "default-branch-red" | "resume-failed", dropped: paths };
}
