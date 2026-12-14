import { guardIsLive } from "./guard.js";
import type { ClaimInfo, GitHubPort } from "./github.js";
import type { Host } from "./host.js";
import { claimRef } from "./outcomes.js";
import { branchFor } from "./run-issue.js";
import type { StateStore } from "./state.js";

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

export type ReleaseResult = "released" | "not-claimed" | "declined" | "held-by-live-session";

// The manual release command. It shows the holder through `confirm` before it changes anything.
export async function releaseClaim(
  deps: { gh: GitHubPort; state: StateStore; host: Host },
  { issueNumber }: { issueNumber: number },
  confirm: (claim: HeldClaim) => Promise<boolean>,
): Promise<ReleaseResult> {
  const { gh, state, host } = deps;
  const claim = await describeClaim(gh, issueNumber);
  if (!claim) return "not-claimed";
  const local = await state.read();
  // The saved claim shows it is this laptop's own, whatever name the claim recorded.
  if (local.issues[issueNumber]?.claimSha === claim.sha && (await guardIsLive(local.guard, host))) {
    return "held-by-live-session";
  }
  if (!(await confirm(claim))) return "declined";
  if (claim.pr !== null) await gh.closePr(claim.pr);
  await requeue(gh, issueNumber, claim.founder, claim.sha);
  return "released";
}
