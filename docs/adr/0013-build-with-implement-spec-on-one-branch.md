# The factory is built one ticket per session with the implement skill

The factory is built with Matt Pocock's `implement` skill, one ticket per session. Each ticket is its own pull request into a shared integration branch, and a founder reviews and merges it. The founder checks the usage window before each session.

Why: the build is the first real test of the factory's own rules. A single long session on one shared branch, as with `implement-spec`, uses one Pro window for the whole build, and it has no step for recovering a run cut off by a usage limit. One ticket per session loses at most one ticket's progress when a limit is reached, and resumes in the same way the factory resumes any issue.

## Considered Options

- The `implement-spec` skill, running the whole ticket graph on one integration branch and ending in one pull request. Replaced on 2026-12-14 because it is heavy on one Pro window and cannot recover a cut-off run.
- The `implement` skill, one ticket per session, which the planning session recommended. Adopted on 2026-12-14.

Amended 2026-12-14: the build uses one ticket per session, replacing the single `implement-spec` run.
