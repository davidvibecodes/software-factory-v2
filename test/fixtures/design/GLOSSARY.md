# Software factory

A project-agnostic, continuous factory in which three founders each run a monitor on their own laptop, draining one target's queue of issues labelled `ready-for-agent`.

## Language

### People and places

**Founder**:
One of the three people who run the factory, each on their own laptop with their own Claude login.
_Avoid_: user, operator, developer

**Target**:
Any GitHub repository the factory is pointed at to build its issues.
_Avoid_: project (when it means a repo), client repo

**Progress repo**:
The repository that holds the factory's own code (the runner, the monitor and the scripts). It is separate from every target, from the skills repo and from the state repo.
_Avoid_: factory copy (for the repo as a whole), platform

**Skills repo**:
The repository that holds the vendored Matt Pocock skills, pinned to one upstream commit and never edited. It is separate from the progress repo, and each laptop keeps a local copy of it.
_Avoid_: skills folder, plugin

**State repo**:
The private repository that holds the presence markers and the interruption counts. It is outside every target.
_Avoid_: database, server

**Local copy**:
The copy of the progress repo or the skills repo kept on a founder's laptop under the project folder. The monitor keeps it current.
_Avoid_: checkout (for the factory's copies; a checkout is the founder's own copy of a target)

**Project folder**:
The founder's per-target folder on their laptop, holding the factory's own clone of the target, untracked files, settings and logs.
_Avoid_: workspace, workdir

**Locked setup content**:
The parts of a target that agents may never change: its agent setup files and the factory's own folders inside the target.
_Avoid_: protected files, read-only files

### The monitor and the runner

**Monitor**:
The plain script that runs on a founder's laptop inside WSL for the whole log-on period. It polls the queue, keeps the local copies current, publishes the active marker, checks approvals and starts workers. It makes no model calls.
_Avoid_: daemon, bot, orchestrator

**Worker**:
A child process of the monitor that claims one issue and runs Claude for it. A laptop runs at most one worker at a time for a target.
_Avoid_: runner (for the child process), job

**Runner**:
The factory's code that claims issues, drives the agent runs and does every GitHub write. The monitor and the worker are both parts of the runner.
_Avoid_: bot, daemon

**Session**:
One period during which a monitor is running for a target on a laptop, from its start until it exits or is stopped.
_Avoid_: run (for a whole sitting), job

**Agent session**:
Claude's saved, resumable conversation for one issue, kept so an interrupted issue can carry on.
_Avoid_: session (on its own), chat

**Run**:
One invocation of the agent: an implement, review, fix or conflict run.
_Avoid_: session, job, step (for the agent call)

**Pass**:
One trip through the merge flow for an issue. An issue gets at most three passes. Waiting for approval is not a pass.
_Avoid_: attempt (for a merge trip), round

**Fix attempt**:
One run that tries to repair a failing check or failing CI, after which the check is run again.
_Avoid_: retry, repair

**Conflict attempt**:
One run that tries to resolve merge conflicts when the default branch is merged in.
_Avoid_: merge retry

**Review run**:
A separate run that reviews a branch after the implement run, only when the diff is above the review threshold. It fixes what it finds and never blocks a merge.
_Avoid_: second review, code review (for the review run)

**Preflight**:
The checks run before a session claims anything: the founder's laptop, the local copies, and when given a target, the target itself.
_Avoid_: health check, readiness check

**Onboarding**:
Preparing a founder's laptop, or a target, for the factory. Onboarding never overwrites a founder's own files.
_Avoid_: setup (on its own, since targets also have a setup command), install

**Sync**:
The monitor's update of a local copy to the version it should be on. A copy is never changed while a worker is running on it.
_Avoid_: pull (for the monitor's update)

### Presence and priority

**Active marker**:
The record a founder's monitor keeps in the state repo while it is running: state, last heartbeat, weekly usage and threshold. It is used for favouring and display, never for claims.
_Avoid_: lock, presence flag

**Heartbeat**:
The update a monitor makes to its active marker on each cycle.
_Avoid_: ping, keep-alive

**Stale marker**:
An active marker with no heartbeat for two monitor cycles. It is ignored, and it is never deleted by another session.
_Avoid_: dead marker, expired marker

**Favour**:
The deterministic choice of one active, idle founder for the next eligible issue, used to reduce overlap. It writes no labels, and the claim ref still decides.
_Avoid_: reserve, assign (a favour is advisory)

### Claims, locks and outcomes

**Handoff contract**:
The rule that an issue is claimable only if it has a body with what to build, acceptance criteria and seams, and an agent brief from an author with write access.
_Avoid_: spec (for an issue), ticket format

**Agent brief**:
The short comment on an issue, written in the triage format, that the agent treats as the contract where it differs from the issue body.
_Avoid_: prompt, instructions

**Seams**:
The test seams named in an issue, where the agent is allowed to write tests. Writing the seams is the confirmation that testing there is wanted.
_Avoid_: test points, hooks

**Claim**:
A session's hold on one issue, taken before work starts and given up when the issue merges, fails or is released. A claim never expires by time.
_Avoid_: lock (for the claim itself), reservation

**Claim lock**:
The shared git ref, `refs/factory/claims/<issue-number>`, that decides which session wins a claim on an issue. Only one session can hold it per issue.
_Avoid_: claim (for the lock), mutex

**Merge lock**:
The shared lock that lets one merge flow run at a time for a target. It is a lease that another session may take over when its holder goes quiet. It is held only for the merge steps, not during the CI wait or the approval wait.
_Avoid_: merge mutex, merge queue

**Merge flow**:
The steps from an open draft pull request to a squash merge: merge in the default branch, run the check, wait for CI and approval, and merge.
_Avoid_: merge step, integration

**Approval**:
One approval from a collaborator who is not the pull request's author. Every merge needs one, and branch protection enforces it.
_Avoid_: sign-off, review (approval is the gate; review is the review run)

**Awaiting review**:
The state of a pull request that has passed the check and waits for approval. The claim and the merge lock are released, and the branch and draft pull request are kept.
_Avoid_: blocked, pending

**Failed work**:
Work that ends without a merge because a run timed out, a check or CI stayed red after its fix attempt, a conflict could not be resolved, or an approval was refused.
_Avoid_: broken work, error

**Interruption**:
A stop that is not the issue's fault: a usage limit, an error from Claude, a runner or network error, or a founder's own stop.
_Avoid_: failure, crash

**Interruption count**:
The number of interruptions on one issue across all founders' laptops, kept in the state repo. The third sends the issue to `ready-for-human`.
_Avoid_: strike, retry count

**Release**:
Giving an issue back to the queue after an interruption or a manual command, with its claim lock and any merge lock removed.
_Avoid_: unclaim, abandon

**Handover**:
A release of saved work with significant progress, so that another founder's session can resume it from its branch with a fresh Claude session. Made with `factory release <issue> --handover`.
_Avoid_: transfer, reassign

**Significant progress**:
The state of saved work where the implement run finished and the check passed on the saved branch. Only such work is handed over.
_Avoid_: progress (on its own)

**Recovery**:
Finding and clearing what a dead session left behind, such as a claim, leftover processes or stale git lock files, before a session claims anything new.
_Avoid_: cleanup (for recovery), repair

**Saved work**:
The commits and working copy kept for an issue that was interrupted, so the same laptop can resume it or it can be handed over.
_Avoid_: cache, draft

**Ready for human**:
The outcome for an issue whose work the factory will not finish, handed to a founder. The outcome is labelled `agent:blocked`.
_Avoid_: failed (on its own)

**Needs info**:
The outcome for an issue that is missing its contract or whose text the agent finds unclear, handed back to its author.
_Avoid_: incomplete, invalid

### Checks and fixtures

**Expected-output fixture**:
A file in an unlocked folder of a target, such as `tests/fixtures/`, that holds the output the target's program should produce. Changing one goes through the approval gate.
_Avoid_: snapshot (in general), golden file (in general)

**Check output**:
The saved result of a target's check. A redacted summary of it is posted on the pull request.
_Avoid_: log (for the check output)

### Limits

**Usage window**:
Claude's five-hour or weekly limit on a founder's account, which the session reads before claiming and may hit during a run.
_Avoid_: quota (on its own), limit (on its own)

**Weekly threshold**:
The weekly usage percentage at which a founder's monitor stops claiming new issues. Each founder sets their own, defaulting to 85%.
_Avoid_: cap, limit (on its own)

**Review threshold**:
The diff size, in changed lines, above which a review run follows the implement run. The default is 400 lines.
_Avoid_: review limit

### Testing

**GitHub stand-in**:
A test double that keeps issues, labels, refs, pull requests and approvals in memory and answers the factory's calls as GitHub does, so the claim, lock and merge rules can be tested without the network.
_Avoid_: mock GitHub, fake server
