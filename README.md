# Software factory

A factory that drains a target repository's queue of `ready-for-agent` issues from a founder's own laptop. The design is in `davidvibecodes/software-factory-design-v2` at the `design-lock` tag.

## Laptop setup checklist

Run `scripts/setup-wizard.sh`, or do these by hand:

1. Use WSL2, as your everyday user, not root.
2. Inside WSL, install Node 22.22.1, Claude Code 2.1.336, `gh` 2.46.0 and git 2.53.0, or newer.
3. Set `git config --global user.name` and `user.email`.
4. Run `gh auth login`.
5. Run `claude` and sign in with your own Pro account. Do not set `ANTHROPIC_API_KEY`.
6. Clone this repo, keep it up to date and free of local changes, then run `npm ci` and `npm link`.
7. Run `factory onboard`. In WSL, other plugins and personal skills must be off; onboarding shows the change for synced ones and writes it only after you type `yes`.

## Target setup

1. Add the agent docs (the `setup-matt-pocock-skills` skill creates all but the last) and commit them to the default branch:
   - an `## Agent skills` section in `CLAUDE.md` or `AGENTS.md`
   - `docs/agents/issue-tracker.md`, `triage.md`, `domain.md` and `commands.md`
2. Run `factory onboard <repo-path>` to create missing labels.
3. Put any untracked files the target needs in `~/.software-factory/<owner>/<repo>/untracked/`.
4. Run `factory preflight <repo-path>`.

`commands.md`:

````markdown
## Setup

```bash
npm ci
```

## Check

```bash
npm test
```

## Untracked files

- `.env.test`
````

## Writing issues

An issue is claimed only if its body has `## What to build`, `## Acceptance criteria` and `## Seams` headings (`Seams` may say `none`, with a reason), and a user with write access has commented an Agent Brief. Output from the `to-tickets` skill has neither a `Seams` section nor a brief, so add both or it goes to `needs-info`.
