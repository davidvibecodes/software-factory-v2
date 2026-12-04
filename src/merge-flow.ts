import type { AgentProvider, RunKind } from "./agent.js";
import type { Clock } from "./clock.js";
import { factoryComment } from "./factory-comment.js";
import type { CheckStatus, GitHubPort } from "./github.js";
import { acquireMergeLock, type MergeLock } from "./merge-lock.js";
import { claimRef, readyForHuman } from "./outcomes.js";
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
}

// "interrupted" and "default-branch-red" leave the claim in place for the caller to release.
export type MergeOutcome =
  | { kind: "merged"; dropped: string[] }
  | { kind: "ready-for-human"; reason: string; dropped: string[] }
  | { kind: "interrupted"; dropped: string[] }
  | { kind: "default-branch-red"; dropped: string[] };

type Step =
  | { next: "merged" | "interrupted" | "default-branch-red" | "new-pass" }
  | { next: "human"; reason: string }
  | { next: "fix"; what: "check" | "CI" };

const human = (reason: string): Step => ({ next: "human", reason });

export async function mergeFlow(deps: MergeDeps, target: MergeTarget): Promise<MergeOutcome> {
  const { gh, ws } = deps;
  const { issueNumber, prNumber, branch } = target;
  const dropped = new Set<string>();
  let fixUsed = false;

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
        if (fixUsed) return human(`the ${step.what} stayed red after its fix attempt`);
        fixUsed = true;
        // The fix runs without the lock; the same pass then takes it again and re-verifies.
        const { stop } = await agentRun("fix");
        if (stop) return stop;
      }
    }
    return human(`it did not merge in ${MAX_PASSES} passes`);
  };

  const agentRun = async (kind: RunKind): Promise<{ stop: Step } | { stop?: undefined; summary?: string }> => {
    const result = await deps.agent.run(issueNumber, target.workingCopy, kind);
    if (result.timedOut) return { stop: human(`the ${kind} run timed out`) };
    if (!result.finished) return { stop: { next: "interrupted" } };
    return { summary: result.summary };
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
    if (summary) await gh.comment(prNumber, factoryComment(`Conflicts resolved:\n\n${deps.redact(summary)}`));

    const ci = await waitForChecks(head);
    if (ci === "red") return red("CI");
    if (ci === "pending") return human("CI did not finish in time");

    if ((await gh.defaultBranchSha()) !== merge.baseSha) return { next: "new-pass" };
    if (!(await lock.renew())) return { next: "new-pass" };
    await gh.markReady(prNumber);
    switch (await gh.squashMerge(prNumber, head)) {
      case "merged":
        return { next: "merged" };
      case "base-moved":
        return { next: "new-pass" };
      case "head-moved":
        return human("someone else changed the issue branch");
      case "approval-required":
        return human("the target requires a human approval; the pull request is left open");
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
    await gh.setLabels(issueNumber, [], ["agent:implement", "agent:review"]);
    await gh.deleteBranch(branch);
    await ws.remove();
    await gh.deleteRef(claimRef(issueNumber));
  };

  const end = await finish();
  const paths = [...dropped];
  if (end.next === "human") {
    await readyForHuman(gh, issueNumber, end.reason);
    return { kind: "ready-for-human", reason: end.reason, dropped: paths };
  }
  return { kind: end.next as "merged" | "interrupted" | "default-branch-red", dropped: paths };
}
