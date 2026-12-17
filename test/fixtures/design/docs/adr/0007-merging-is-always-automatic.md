# Every merge needs an approval from another founder

The factory merges only after a second founder has approved the pull request. The approval is enforced by the target's branch protection: one approval from a collaborator who is not the pull request's author. GitHub does not let a pull request's author approve their own pull request, and the runner opens pull requests under the session owner's login, so the fixer cannot approve its own change.

The merge flow merges the default branch into the issue branch rather than rebasing, which is what Sandcastle's own update workflow does. It waits for every check on the pull request, confirms the default branch has not moved and squash merges the verified head. The approval is checked on each monitor cycle. An issue waiting for approval is in the `awaiting-review` state, which releases its claim and merge lock and keeps its branch and draft pull request. Once approved, a merge-only pass runs the merge flow again. Waiting does not count as a pass.

Preflight stops a session on a target that has no approval rule. Because branch protection on a private target may need a paid GitHub plan, that plan requirement is checked before the rule is relied on, and the open question is recorded in the change plan.

## Considered Options

- Fully automatic merging with no approval, which the founders chose on 2026-12-04. Replaced on 2026-12-14 because a second look before anything lands is worth the waiting time.
- A per-target human-review brake that leaves the pull request open for a founder. Replaced by the approval gate, which runs for every target.
- Rebasing onto the default branch, as the brief first asked. Replaced by merging, as before.

Amended 2026-12-14: replaces the automatic-merge decision with the approval gate.
