import type { RunKind } from "./agent.js";
import { agentRun, type InterruptCause } from "./agent-run.js";
import type { GitHubPort } from "./github.js";
import { factoryComment } from "./factory-comment.js";
import { filteredIssueText } from "./issue-text.js";
import { mergeFlow, type MergeDeps, type MergeOutcome } from "./merge-flow.js";
import { needsInfo, readyForHuman } from "./outcomes.js";
import { newProgress, type Progress } from "./progress.js";

export type IssueOutcome = MergeOutcome | { kind: "needs-info"; reason: string; dropped: string[] };

export const branchFor = (founder: string, issueNumber: number): string =>
  `factory/${founder}/issue-${issueNumber}`;

// Changed lines above which a review run follows the implement run. The project settings file can set it.
export const DEFAULT_REVIEW_LINES = 400;

type Stop =
  | { kind: "human"; reason: string }
  | { kind: "needs-info"; reason: string }
  | { kind: "interrupted"; cause: InterruptCause }
  | { kind: "resume-failed" }
  | { kind: "default-branch-red" };

// Takes a claimed issue from a fresh working copy to the end of the merge flow.
// "interrupted", "resume-failed" and "default-branch-red" leave the claim for the caller to deal with.
// `progress` is updated in place and saved after each step, so that a resumed issue carries on.
export async function runIssue(
  deps: MergeDeps,
  {
    issueNumber,
    founder,
    progress = newProgress(),
    save = async () => {},
    resumeFrom,
    reviewLines = DEFAULT_REVIEW_LINES,
  }: {
    issueNumber: number;
    founder: string;
    progress?: Progress;
    save?: () => Promise<void>;
    resumeFrom?: string;
    reviewLines?: number;
  },
): Promise<IssueOutcome> {
  const { gh, ws, agent, redact } = deps;
  // A handed-over issue continues on the branch its handover named, which was pushed before the handover.
  const branch = resumeFrom ?? branchFor(founder, issueNumber);
  const dropped = new Set<string>();
  const run = async (kind: RunKind) => {
    const { result, stop } = await agentRun(agent, issueNumber, ws.path, kind, progress, save);
    await save();
    const mapped: Stop | undefined =
      stop?.kind === "timeout" ? { kind: "human", reason: stop.reason } : stop;
    return { result, stop: mapped };
  };

  const restore = async (): Promise<boolean> => {
    for (const path of await ws.restoreLocked()) dropped.add(path);
    return ws.hasChanges();
  };

  const nothingLeft: Stop = { kind: "human", reason: "nothing was left after restoring locked setup content" };

  const checkWithOneFix = async (): Promise<Stop | null> => {
    for (;;) {
      if (!(await restore())) return nothingLeft;
      if ((await ws.runCheck()) === "green") return null;
      if ((await ws.runCheckOnDefaultBranch()) === "red") return { kind: "default-branch-red" };
      if (progress.checkFixUsed) return { kind: "human", reason: "the check stayed red after its fix attempt" };
      const { stop } = await run("fix");
      if (stop) return stop;
      progress.checkFixUsed = true;
      await save();
    }
  };

  const work = async (): Promise<Stop | null> => {
    if (!progress.started) {
      const setup = resumeFrom === undefined ? await ws.create(branch) : await ws.attach(branch);
      if (setup === "red") return { kind: "default-branch-red" };
      progress.started = true;
      await save();
    }
    await ws.writeIssueText(filteredIssueText(await gh.getIssue(issueNumber)));

    if (!progress.implemented) {
      const implement = await run("implement");
      if (implement.result.needsInfo) return { kind: "needs-info", reason: implement.result.needsInfo };
      if (implement.stop) return implement.stop;
      // An interrupted run's commits were never counted, so the branch itself is asked too.
      if (progress.commits === 0) {
        if (!(await ws.hasChanges())) return { kind: "human", reason: "the implement run made no commits" };
        progress.commits = 1;
      }
      progress.implemented = true;
      await save();
    }

    // The review run follows only a change above the threshold. The decision is kept, so a resume does not make it again.
    if (!progress.review) {
      if ((await ws.changedLines()) <= reviewLines) {
        progress.review = {};
        await save();
      } else {
        await gh.setLabels(issueNumber, ["agent:review"], ["agent:implement"]);
        const { result, stop } = await run("review");
        if (stop) return stop;
        progress.review = { summary: result.summary, inline: result.inline };
        await gh.setLabels(issueNumber, ["agent:implement"], ["agent:review"]);
        await save();
      }
    }

    // Past this point the merge flow verifies; a resumed copy may be part way through a merge.
    if (progress.checked) return null;
    const failed = await checkWithOneFix();
    if (failed) return failed;
    progress.checked = true;
    await save();
    return null;
  };

  const draftPr = () => ensureDraftPr(gh, branch, issueNumber);

  const postReview = async (pr: number): Promise<void> => {
    const { review } = progress;
    if (progress.reviewPosted || (!review?.summary && !review?.inline?.length)) return;
    await gh.reviewPr(
      pr,
      factoryComment(redact(review.summary ?? "")),
      (review.inline ?? []).map((c) => ({ ...c, body: factoryComment(redact(c.body)) })),
    );
    progress.reviewPosted = true;
    await save();
  };

  const stop = await work();
  const paths = () => [...dropped];

  if (!stop) {
    if ((await ws.pushWithLease()) === null) {
      const reason = "someone else changed the issue branch";
      await readyForHuman(gh, issueNumber, reason);
      return { kind: "ready-for-human", reason, dropped: paths() };
    }
    const prNumber = await draftPr();
    await postReview(prNumber);
    const merged = await mergeFlow(deps, { issueNumber, prNumber, branch, workingCopy: ws.path, progress, save });
    await save();
    return { ...merged, dropped: [...new Set([...dropped, ...merged.dropped])] };
  }

  if (stop.kind === "needs-info") {
    await needsInfo(gh, issueNumber, redact(stop.reason));
    await ws.remove();
    return { kind: "needs-info", reason: stop.reason, dropped: paths() };
  }

  if (stop.kind === "human") {
    // Failed work with commits is kept as a draft pull request, never with locked content in it.
    if (progress.commits > 0 && (await restore()) && (await ws.pushWithLease()) !== null) {
      await postReview(await draftPr());
    }
    await readyForHuman(gh, issueNumber, stop.reason);
    return { kind: "ready-for-human", reason: stop.reason, dropped: paths() };
  }

  return { ...stop, dropped: paths() };
}

// The merge-only pass for a pull request that a person has approved: the issue branch in a fresh working copy, then the merge flow.
export async function mergeApproved(
  deps: MergeDeps,
  { issueNumber, branch, save = async () => {} }: { issueNumber: number; branch: string; save?: () => Promise<void> },
): Promise<IssueOutcome> {
  const { gh, ws } = deps;
  if ((await ws.attach(branch)) === "red") return { kind: "default-branch-red", dropped: [] };
  const prNumber = await gh.findPr(branch);
  if (prNumber === null) {
    const reason = "its pull request was closed before it merged";
    await readyForHuman(gh, issueNumber, reason);
    return { kind: "ready-for-human", reason, dropped: [] };
  }
  return mergeFlow(deps, { issueNumber, prNumber, branch, workingCopy: ws.path, progress: newProgress(), save });
}

export async function ensureDraftPr(gh: GitHubPort, branch: string, issueNumber: number): Promise<number> {
  return (
    (await gh.findPr(branch)) ??
    gh.createDraftPr(branch, `Issue #${issueNumber}`, `Closes #${issueNumber}\n\nBuilt by the software factory.`)
  );
}
