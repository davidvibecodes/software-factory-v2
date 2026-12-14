# Software factory

A factory that works through a target repository's `ready-for-agent` issues on your own laptop, with your own GitHub and Claude accounts. Each change is built on its own branch, checked, and merged only after a person has approved its pull request. The design is in `davidvibecodes/software-factory-design-v2`.

## Install on WSL

Run this inside WSL, as your everyday user (not root), from a clone of this repo:

```bash
git clone https://github.com/davidvibecodes/software-factory-v2.git
cd software-factory-v2
bash scripts/install-wsl.sh
```

The script installs git, Node 22.22.1 (through nvm), the GitHub CLI and Claude Code, runs `npm ci`, and puts a `factory` command in `~/.local/bin`. It is safe to run again. At the end it lists the three sign-in steps only you can do:

1. `gh auth login`, signing in as your GitHub account.
2. `claude`, then sign in with your own Claude Pro account and exit. Do not set `ANTHROPIC_API_KEY`.
3. `factory onboard`, which shows any change to your Claude settings before writing it. Type `yes` only if you accept it.

Keep this clone clean and up to date (`git switch main && git pull`). The factory refuses to start when it has local changes.

## Set up a target repo

1. On the target's default branch, add the agent docs: an `## Agent skills` section in `CLAUDE.md` or `AGENTS.md`, and `docs/agents/issue-tracker.md`, `triage.md`, `domain.md` and `commands.md`. The `setup-matt-pocock-skills` skill creates all but `commands.md`.
2. Write `commands.md` with the commands the factory runs:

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

3. Add a branch rule on the default branch that requires one approval from a person.
4. Run `factory onboard <repo-path>` once. It creates the labels.
5. Run `factory preflight <repo-path>`. It checks the laptop and the target. Fix what it prints, then run it again.

## Use it

**Write an issue.** Give it the headings `## What to build`, `## Acceptance criteria` and `## Seams` (`Seams` may say `none`, with a reason). Add a comment with an `Agent Brief` from someone with write access. Issues that miss these go to `needs-info`. Then add the label `ready-for-agent`.

**Start the factory.**

```
factory run <repo-path>        works through the queue, then stops
factory monitor <repo-path>    stays up and checks the queue every 10 minutes
```

**Watch it.** `factory status <repo-path>` shows the queue, the issues waiting for approval, the claims, the merge lock and any saved work.

**Approve.** When an issue is `awaiting-review`, approve its pull request on GitHub, from an account other than the one that opened it. The next pass merges it.

**Stop it.** `factory stop <repo-path>` lets the issue in hand finish, then ends the session.

**When something is stuck.**

- To give up an issue's claim, run `factory release <issue> <repo-path>`. Add `--yes` to skip the question.
- To hand saved work to another founder, run `factory release <issue> <repo-path> --handover`. The implement run and the check must have finished, and a draft pull request must exist.
- An issue interrupted three times goes to `ready-for-human`. Retry it by closing the draft pull request and relabelling the issue `ready-for-agent`.

**Settings.** Each target has a settings file at `~/.software-factory/<owner>/<repo>/settings.json`. Useful keys are `maxIssues`, `reviewLines` (default 400), `lean` (default off), `watchMinutes` (default 10) and `runMinutes`. The weekly usage limit is 85% by default. Change it with `--weekly-limit <percent>` on `run` or `monitor`, or set `FACTORY_WEEKLY_LIMIT` in `~/.software-factory/.env`.

**Where things are.** Logs and reports for each target are under `~/.software-factory/<owner>/<repo>/`. Logs are not redacted, so check them before you share them.

## Run the monitor from Windows

Everything stays in WSL. Only the monitor is started from Windows, through a launcher in `scripts/windows`. Clone the repo inside WSL, then run this once in PowerShell, using your own WSL user name, your target's clone path in WSL, and your WSL distribution if you have more than one:

```
powershell -ExecutionPolicy Bypass -File "\\wsl.localhost\Ubuntu\home\<you>\software-factory-v2\scripts\windows\install-launcher.ps1" -Mode SignIn -Target '~/targets/my-project' -Distro Ubuntu
```

Choose one start mode:

- `SignIn` starts the monitor in the background each time you sign in to Windows (a Task Scheduler job named "Software factory monitor").
- `Shortcut` only adds the shortcuts. The monitor starts when you use one.
- `Manual` adds the shortcuts and prints the two commands to run by hand.

Every mode adds two shortcuts under Start menu > "Software factory": "Software factory monitor" opens the monitor in a window, and "Software factory monitor (background)" runs it hidden. Pin either one to the taskbar. Each run of the launcher copies the script to `%LOCALAPPDATA%\software-factory`, so run it again after you update the repo.

The background monitor writes its output to `~/.software-factory/monitor.log` in WSL. Stop it from WSL with `factory stop <repo-path>`. To remove the sign-in task, run `Unregister-ScheduledTask -TaskName "Software factory monitor" -Confirm:$false` in PowerShell. The weekly usage limit is read from `~/.software-factory/.env` in WSL, as described under Settings.

## Real-agent scenarios

```
npm run scenario -- 1    # drain, on a private Node and a public Python target
npm run scenario -- 3    # failure paths
npm run scenario -- 4    # interruptions; asks you to close a terminal once
```

Each run creates throwaway GitHub repositories, uses your Claude usage window and onboards the laptop, after you type `yes`. Preflight needs this repo clean and up to date with GitHub. Pushing the targets' CI file needs the `workflow` scope on `gh`. The report is saved under `~/.software-factory-scenarios/reports/` and is not posted; the repositories are kept.

## Manual setup

The install script does these steps. Use this list only if you cannot run it.

1. Use WSL2, as your everyday user, not root.
2. Inside WSL, install Node 22.22.1, Claude Code 2.1.336, `gh` 2.46.0 and git 2.53.0, or newer.
3. Set `git config --global user.name` and `user.email`.
4. Run `gh auth login`.
5. Run `claude` and sign in with your own Pro account. Do not set `ANTHROPIC_API_KEY`.
6. Clone this repo, keep it up to date and free of local changes, then run `npm ci` and `npm link`. If `npm link` fails with `EACCES`, run `mkdir -p ~/.local/bin && ln -s "$PWD/bin/factory" ~/.local/bin/factory` instead, with `~/.local/bin` on your `PATH`.
7. Run `factory onboard`. In WSL, other plugins and personal skills must be off; onboarding shows the change for synced ones and writes it only after you type `yes`.
