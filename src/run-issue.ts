import type { RunKind, RunResult } from "./agent.js";
import { filteredIssueText } from "./issue-text.js";
import { mergeFlow, type MergeDeps, type MergeOutcome } from "./merge-flow.js";
import { needsInfo, readyForHuman } from "./outcomes.js";

export type IssueOutcome = MergeOutcome | { kind: "needs-info"; reason: string; dropped: string[] };

export const branchFor = (founder: string, issueNumber: number): string =>
  `factory/${founder}/issue-${issueNumber}`;

type Stop =
  | { kind: "human"; reason: string }
  | { kind: "needs-info"; reason: string }
  | { kind: "interrupted" }
  | { kind: "default-branch-red" };

// Takes a claimed issue from a fresh working copy to the end of the merge flow.
// "interrupted" and "default-branch-red" leave the claim in place for the caller to release.
export async function runIssue(
  deps: MergeDeps,
  { issueNumber, founder }: { issueNumber: number; founder: string },
): Promise<IssueOutcome> {
  const { gh, ws, agent, redact } = deps;
  const branch = branchFor(founder, issueNumber);
  const dropped = new Set<string>();
  let commits = 0;
  let review: RunResult | undefined;

  const run = async (kind: RunKind): Promise<{ result: RunResult; stop?: Stop }> => {
    const result = await agent.run(issueNumber, ws.path, kind);
    commits += result.commits;
    if (result.timedOut) return { result, stop: { kind: "human", reason: `the ${kind} run timed out` } };
    if (!result.finished) return { result, stop: { kind: "interrupted" } };
    return { result };
  };

  const restore = async (): Promise<boolean> => {
    for (const path of await ws.restoreLocked()) dropped.add(path);
    return ws.hasChanges();
  };

  const nothingLeft: Stop = { kind: "human", reason: "nothing was left after restoring locked setup content" };

  const checkWithOneFix = async (): Promise<Stop | null> => {
    for (let fixed = false; ; fixed = true) {
      if (!(await restore())) return nothingLeft;
      if ((await ws.runCheck()) === "green") return null;
      if ((await ws.runCheckOnDefaultBranch()) === "red") return { kind: "default-branch-red" };
      if (fixed) return { kind: "human", reason: "the check stayed red after its fix attempt" };
      const { stop } = await run("fix");
      if (stop) return stop;
    }
  };

  const work = async (): Promise<Stop | null> => {
    if ((await ws.create(branch)) === "red") return { kind: "default-branch-red" };
    await ws.writeIssueText(filteredIssueText(await gh.getIssue(issueNumber)));

    const implement = await run("implement");
    if (implement.result.needsInfo) return { kind: "needs-info", reason: implement.result.needsInfo };
    if (implement.stop) return implement.stop;
    if (commits === 0) return { kind: "human", reason: "the implement run made no commits" };

    await gh.setLabels(issueNumber, ["agent:review"], ["agent:implement"]);
    const reviewed = await run("review");
    if (reviewed.stop) return reviewed.stop;
    review = reviewed.result;
    await gh.setLabels(issueNumber, ["agent:implement"], ["agent:review"]);

    return checkWithOneFix();
  };

  const draftPr = async (): Promise<number> =>
    (await gh.findPr(branch)) ??
    gh.createDraftPr(branch, `Issue #${issueNumber}`, `Closes #${issueNumber}\n\nBuilt by the software factory.`);

  const postReview = async (pr: number): Promise<void> => {
    if (!review?.summary && !review?.inline?.length) return;
    await gh.reviewPr(
      pr,
      redact(review.summary ?? ""),
      (review.inline ?? []).map((c) => ({ ...c, body: redact(c.body) })),
    );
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
    const merged = await mergeFlow(deps, { issueNumber, prNumber, branch, workingCopy: ws.path });
    return { ...merged, dropped: [...new Set([...dropped, ...merged.dropped])] };
  }

  if (stop.kind === "needs-info") {
    await needsInfo(gh, issueNumber, redact(stop.reason));
    await ws.remove();
    return { kind: "needs-info", reason: stop.reason, dropped: paths() };
  }

  if (stop.kind === "human") {
    // Failed work with commits is kept as a draft pull request, never with locked content in it.
    if (commits > 0 && (await restore()) && (await ws.pushWithLease()) !== null) {
      await postReview(await draftPr());
    }
    await readyForHuman(gh, issueNumber, stop.reason);
    return { kind: "ready-for-human", reason: stop.reason, dropped: paths() };
  }

  return { kind: stop.kind, dropped: paths() };
}
