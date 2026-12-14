# All of Matt Pocock's skills are vendored unedited in their own repository, pinned to one commit, and no other skill plugins are used

The skills repository vendors all 27 skills in the upstream plugin manifest at commit `58af1d7`, never edits them, and is kept separate from the progress repository. The monitor keeps a local copy of the skills repository on each founder's laptop, synced to the version the progress repository names. The copy is linked into each founder's `~/.claude/skills`, so interactive sessions and unattended runs use the same copies. Updating them is a deliberate change to the skills repository, followed by a smoke test, and then a change to the version the progress repository names. A founder never has to pull the skills by hand, and a copy is never changed while a run is using it.

Unattended runs load the founder's personal Claude setup, including connectors and MCP servers, but no other skill plugins or personal skills. Preflight stops a session if one is on, including skills synced from claude.ai. Customisation happens around the skills, in prompts, workflows and runner code, never inside them.

## Considered Options

- The `--plugin-dir` flag with a renamed copy, which the first smoke test used. Replaced by links, which unattended runs read the same way interactive sessions do.
- Keeping the skills inside the progress repository. Replaced on 2026-12-14 by a separate repository, so the skills can change on their own schedule and be pinned separately.
- Checking GitHub for skill changes on every run. Replaced on 2026-12-14 by the monitor's local sync, which costs no model use and keeps every laptop on the same version.

Amended 2026-12-14: the skills live in their own repository and are kept current on each laptop by the monitor.
