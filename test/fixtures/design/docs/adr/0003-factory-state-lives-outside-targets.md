# All factory state lives outside target repos, and presence lives in a private state repository

Everything the factory keeps for a target lives in the founder's project folder, not in the target: the factory's own clone of the target, untracked files, a settings file and logs. The founder's own checkout is only used to identify the GitHub remote, and the factory never changes it. Nothing factory-specific is committed to a target, and Sandcastle's worktree folder is hidden from the target's git. This keeps targets tidy; it does not protect them from the agent, which is unsandboxed (see ADR 0001).

Presence, usage and interruption counts are shared between the three founders, so they cannot live only on one laptop. They live in a separate private repository, the state repository (see ADR 0014). The state repository is outside every target, so this decision still holds for targets: a target never receives presence, usage or counts.

The claim and merge locks are git refs on the target's remote (ADR 0004). These are the only factory objects a target receives, and they are kept out of its branches.

Amended 2026-12-14: adds the private state repository as the second place outside the project folder.
