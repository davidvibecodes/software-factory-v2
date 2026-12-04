# All of Matt Pocock's skills are linked in unedited, pinned to one commit, and no other skill plugins are used

The factory vendors all 27 skills in the upstream plugin manifest at commit `58af1d7`, never edits them, and links them into each founder's `~/.claude/skills`, so interactive sessions and unattended runs use the same copies. Updating them is a deliberate change to the factory repo followed by a smoke test. Unattended runs load the founder's personal Claude setup, including connectors and MCP servers, but no other skill plugins or personal skills; preflight stops a session if one is on, including skills synced from claude.ai. Customisation happens around the skills, in prompts, workflows and runner code, never inside them.

## Considered Options

- The `--plugin-dir` flag with a renamed copy, which the first smoke test used. Replaced by links, which unattended runs read the same way interactive sessions do.
