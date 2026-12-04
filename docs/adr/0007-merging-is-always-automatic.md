# Merging is always automatic: merge the default branch in, then squash

The factory merges without a human review brake, because the founders chose that over a per-target brake. It merges the default branch into the issue branch rather than rebasing, which is what Sandcastle's own update workflow does. It waits for every check on the pull request, confirms the default branch has not moved and squash merges the verified head. A target's human-approval rule leaves the pull request open for a founder.

## Considered Options

- A per-target human-review brake, which the in-progress software-factory skill advises when starting. The founders declined it.
- Rebasing onto the default branch, as the brief first asked. Replaced by merging.
