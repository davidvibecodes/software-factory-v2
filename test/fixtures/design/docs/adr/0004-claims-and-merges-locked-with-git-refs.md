# Claims and merges are locked with git refs

Two shared locks stop collisions across three laptops: a claim lock per issue, created only if it does not exist, and a single merge lock per target. Both are git refs on the target's remote, because a conditional ref creation is atomic on GitHub, while assignees and labels are not. The claim lock is `refs/factory/claims/<issue-number>`. The merge lock is a renewable lease of about fifteen minutes that another session may take over when its holder stops renewing. Every renewal, takeover and delete applies only if the ref still holds the value expected. Assignees and labels show the claim to people; the ref decides who wins.

The merge lock is held only for the merge steps: merging the default branch in, the check, the push, and the final default-branch recheck with the squash merge. It is not held while CI runs or while a pull request waits for approval.

Claims never expire by time. Presence markers in the state repository (ADR 0014) use the same ref rule for their heartbeats, but they never decide a claim.

Amended 2026-12-14: the merge lock is held only for the merge steps, and presence markers use the same ref rule.

## Considered Options

- Assign and then re-read, the brief's protocol. Rejected because two near-simultaneous claimers can both see two assignees and both yield, and it cannot tell apart two sessions run by one founder.
- A branch named per founder as the lock. Rejected because the name differs between founders.
- Time-based takeover of claims, as used by a public merge-queue tool. Rejected because a slow but live session would be taken over.
