# All factory state lives outside target repos

Everything the factory keeps for a target lives in the founder's project folder, not in the target: the factory's own clone of the target, untracked files, a settings file and logs. The founder's own checkout is only used to identify the GitHub remote, and the factory never changes it. Nothing factory-specific is committed to a target, and Sandcastle's worktree folder is hidden from the target's git. This keeps targets tidy; it does not protect them from the agent, which is unsandboxed (see the decision on the unsandboxed agent).
