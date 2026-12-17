# Three founders draining one queue (scenario 2)

Run on a throwaway project, not a real one. Each founder uses their own laptop and Claude account.

## One person, before the others start

1. Create a private test repo with a `check` command, CI, and the agent docs listed in the README.
2. Invite the other two with **write** access, and wait for them to accept.
3. Run `factory onboard <repo-path>` once to create the labels.
4. Write 6 to 9 small issues. Each needs `## What to build`, `## Acceptance criteria`, `## Seams` (name the function and test file if you ask for a test), and a comment containing `Agent Brief`. Chain two or three with `## Blocked by`.
5. Do not add `ready-for-agent` yet.

## Each founder

1. Follow the README's laptop checklist, or run `scripts/setup-wizard.sh`.
2. Check `git config --global user.name` and `user.email` are your own, not a test placeholder.
3. Onboarding switches off your synced claude.ai plugins and skills. Read the change before typing `yes`.
4. `git switch main && git pull` in the factory repo, with no local changes.
5. Clone the test repo and run `factory preflight <repo-path>`. All three must pass before anyone runs.

## The run

1. Add `ready-for-agent` to every issue.
2. All three start `factory run <repo-path>` at about the same moment.
3. Watch with `factory status <repo-path>`.
4. Approve each pull request when it is ready. An issue waits in `awaiting-review` until a person approves its pull request, and then a later pass merges it. Approve from a founder's account other than the pull request's author, because GitHub does not let an author approve their own pull request.

A session ends when it finds nothing it can claim, even while others still hold issues that block the rest. Use `factory run <repo-path> --watch` to keep it waiting.

## Pass or fail

- [ ] Each issue was claimed by exactly one founder.
- [ ] Every issue was merged, or was handed back with a reason a person agrees with.
- [ ] Every merge had one approval from a person other than the pull request's author.
- [ ] Blocked issues merged in order.
- [ ] No two pull requests for one issue.
- [ ] `factory status` ends with no claims, a free merge lock and no saved work, on all three laptops.
- [ ] No factory processes left running.
- [ ] Any conflict summary in a pull request comment did not undo someone's deliberate change.

If something goes wrong, stop with `factory stop <repo-path>`, and keep `~/.software-factory/<owner>/<repo>/logs/` and `reports/`. Logs are not redacted: check them before sharing.

Record each line as VERIFIED, FAILED or UNVERIFIABLE on an issue in the factory repo.
