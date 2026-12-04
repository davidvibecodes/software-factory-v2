# Claims and merges are locked with git refs

Two shared locks stop collisions across three laptops: a claim lock per issue, created only if it does not exist, and a single merge lock per target. Both are git refs on the target's remote, because a conditional ref creation is atomic on GitHub, while assignees and labels are not. The merge lock is a renewable lease of about fifteen minutes that another session may take over when its holder stops renewing, and every renewal, takeover and delete applies only if the ref still holds the value expected. Assignees and labels show the claim to people; the ref decides who wins.

## Considered Options

- Assign and then re-read, the brief's protocol. Rejected because two near-simultaneous claimers can both see two assignees and both yield, and it cannot tell apart two sessions run by one founder.
- A branch named per founder as the lock. Rejected because the name differs between founders.
