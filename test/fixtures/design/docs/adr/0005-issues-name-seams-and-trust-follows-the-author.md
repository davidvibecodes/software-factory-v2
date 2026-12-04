# Issues name their test seams; trust follows the author, not the repo's visibility

An issue is claimed only if its body names its test seams under a `Seams` heading, which makes writing them the confirmation that the agent may test there. It is also claimed only if its author has write or admin permission on the target, and only comments by such users reach the agent. The factory does not check the target's visibility, so public targets are allowed; the author check is what keeps outsiders' text away from an agent that runs without permission checks. Leaf issues only: an issue with open sub-issues is not claimable.

## Considered Options

- Letting the agent pick seams. Rejected because it removes the confirmation that testing happens where the founders want.
- Trusting private repos through collaborator visibility. Replaced because the founders want public targets so that branch protection is available on the free plan.
