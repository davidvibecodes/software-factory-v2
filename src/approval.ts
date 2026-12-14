// The approval gate's rule over a pull request's reviews, as GitHub lists them (oldest first).
// A person's latest verdict decides: a bot or an app never counts, and a comment does not change a verdict.
// Branch protection still decides whether a merge is allowed; this only says whether a person has approved.

export interface ReviewRecord {
  state: string; // APPROVED, CHANGES_REQUESTED, COMMENTED, DISMISSED or PENDING
  user: { login: string; type: string } | null;
}

export function humanApproved(reviews: ReviewRecord[]): boolean {
  const latest = new Map<string, string>();
  for (const review of reviews) {
    if (!review.user || review.user.type !== "User") continue;
    if (review.state === "COMMENTED" || review.state === "PENDING") continue;
    latest.set(review.user.login, review.state);
  }
  return [...latest.values()].includes("APPROVED");
}
