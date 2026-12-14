import { factoryComment } from "./factory-comment.js";
import type { GitHubPort } from "./github.js";

export const claimRef = (issueNumber: number): string => `refs/factory/claims/${issueNumber}`;

// Hands failed work to a founder: labels, unassign, a short reason, and the claim given up.
export async function readyForHuman(gh: GitHubPort, issueNumber: number, reason: string): Promise<void> {
  const issue = await gh.getIssue(issueNumber);
  await gh.setLabels(issueNumber, ["ready-for-human", "agent:blocked"], ["agent:implement", "agent:review", "awaiting-review"]);
  for (const user of issue.assignees) await gh.unassign(issueNumber, user);
  await gh.comment(
    issueNumber,
    factoryComment(
      `Not merged: ${reason}.\n\nTo retry, close the draft pull request and label this issue \`ready-for-agent\`.`,
    ),
  );
  await gh.deleteRef(claimRef(issueNumber));
}

// Parks an approved-to-be pull request until a person approves it: the label, and the claim given up.
// The branch, its draft pull request and the assignee stay.
export async function awaitingReview(gh: GitHubPort, issueNumber: number): Promise<void> {
  await gh.setLabels(issueNumber, ["awaiting-review"], ["agent:implement", "agent:review"]);
  await gh.deleteRef(claimRef(issueNumber));
}

// Hands an unclear or incomplete issue back to its author.
export async function needsInfo(
  gh: GitHubPort,
  issueNumber: number,
  questions: string,
  { claimed = true } = {}, // false for an issue turned away before any claim
): Promise<void> {
  const issue = await gh.getIssue(issueNumber);
  await gh.setLabels(issueNumber, ["needs-info"], ["ready-for-agent", "agent:implement", "agent:review"]);
  for (const user of issue.assignees) await gh.unassign(issueNumber, user);
  await gh.comment(issueNumber, factoryComment(`This issue needs information before it can be built:\n\n${questions}`));
  if (claimed) await gh.deleteRef(claimRef(issueNumber));
}
