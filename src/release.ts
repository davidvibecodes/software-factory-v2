import { guardIsLive } from "./guard.js";
import type { ClaimInfo, GitHubPort } from "./github.js";
import type { Host } from "./host.js";
import { handoverComment } from "./handover.js";
import { claimRef } from "./outcomes.js";
import { branchFor } from "./run-issue.js";
import type { IssueState, StateStore } from "./state.js";

export interface HeldClaim extends ClaimInfo {
  sha: string;
  labels: string[];
  pr: number | null;
}

export async function describeClaim(gh: GitHubPort, issueNumber: number): Promise<HeldClaim | null> {
  const sha = await gh.readRef(claimRef(issueNumber));
  if (sha === null) return null;
  const info = await gh.readClaimCommit(sha);
  const { labels } = await gh.getIssue(issueNumber);
  return { ...info, sha, labels, pr: await gh.findPr(branchFor(info.founder, issueNumber)) };
}

// Puts a claimed issue back in the queue, applying only if the claim is still the one expected.
export async function requeue(gh: GitHubPort, issueNumber: number, founder: string, sha: string): Promise<void> {
  if ((await gh.readRef(claimRef(issueNumber))) !== sha) return;
  const issue = await gh.getIssue(issueNumber);
  if (issue.state === "open") {
    await gh.setLabels(issueNumber, ["ready-for-agent"], ["agent:implement", "agent:review", "awaiting-review"]);
    if (issue.assignees.includes(founder)) await gh.unassign(issueNumber, founder);
  }
  await gh.deleteRefIfMatches(claimRef(issueNumber), sha);
}

export type ReleaseResult =
  | "released"
  | "handed-over"
  | "not-claimed"
  | "declined"
  | "held-by-live-session"
  | "not-significant"
  | "no-pull-request";

// Hands this laptop's saved work to another founder. Only work that finished its implement run and its check, and has
// a draft pull request, can be handed over. The pull request and its branch stay; the claim, if any, is given up.
async function handOver(
  deps: { gh: GitHubPort; state: StateStore },
  issueNumber: number,
  claim: HeldClaim | null,
  saved: IssueState | undefined,
  confirm: (claim: HeldClaim | null) => Promise<boolean>,
): Promise<ReleaseResult> {
  const { gh, state } = deps;
  const founder = saved?.founder ?? claim?.founder;
  if (!saved?.progress?.implemented || !saved.progress.checked || !founder) return "not-significant";
  // A claim held by another laptop is not this laptop's saved work.
  if (claim && saved.claimSha !== claim.sha) return "not-significant";
  const branch = saved.branch ?? branchFor(founder, issueNumber);
  if ((await gh.findPr(branch)) === null) return "no-pull-request";
  if (!(await confirm(claim))) return "declined";
  await gh.comment(issueNumber, handoverComment(branch, saved.textHash));
  if (claim) await requeue(gh, issueNumber, claim.founder, claim.sha);
  const local = await state.read();
  delete local.issues[issueNumber];
  await state.write(local);
  return "handed-over";
}

// The manual release command. It shows the holder through `confirm` before it changes anything.
export async function releaseClaim(
  deps: { gh: GitHubPort; state: StateStore; host: Host },
  { issueNumber, handover = false }: { issueNumber: number; handover?: boolean },
  confirm: (claim: HeldClaim | null) => Promise<boolean>,
): Promise<ReleaseResult> {
  const { gh, state, host } = deps;
  const claim = await describeClaim(gh, issueNumber);
  const local = await state.read();
  const saved = local.issues[issueNumber];
  // The saved claim shows it is this laptop's own, whatever name the claim recorded.
  if (claim && saved?.claimSha === claim.sha && (await guardIsLive(local.guard, host))) {
    return "held-by-live-session";
  }
  if (handover) return handOver(deps, issueNumber, claim, saved, confirm);
  if (!claim) return "not-claimed";
  if (!(await confirm(claim))) return "declined";
  if (claim.pr !== null) await gh.closePr(claim.pr);
  await requeue(gh, issueNumber, claim.founder, claim.sha);
  return "released";
}
