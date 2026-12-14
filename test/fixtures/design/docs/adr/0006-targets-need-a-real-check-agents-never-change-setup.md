# Targets need a real check, and agents never change the factory's setup

A target is refused unless it has its agent setup files, its labels and a check command that runs real tests or another automated check. The check may compare the target's output with expected-output fixtures. The agent may work on the project, its issues, its memory notes and its codebase, but not on locked setup content: its agent docs, Claude and agent folders, and the factory's own folder inside the target. After each agent run the runner restores locked content from the default branch, reruns the check and names what it dropped, and an issue left with nothing after that goes to ready-for-human. This guards what is pushed and merged; it cannot guard the laptop itself.

Expected-output fixtures live in an unlocked folder of the target, such as `tests/fixtures/`, so that a run can create or update them. A change to a fixture is a change to the target's code. It therefore goes through the approval gate (ADR 0007) like any other change, which is what stops an agent from weakening a fixture to make a check pass. The `commands.md` file itself stays in the locked agent docs and is written by a founder.

Amended 2026-12-14: expected-output fixtures are allowed in an unlocked folder and are approved through the gate.
