# Software factory

A project-agnostic, continuous factory in which three founders each run a session on their own laptop, draining one target's queue of issues labelled `ready-for-agent`.

## Language

### People and places

**Founder**:
One of the three people who run the factory, each on their own laptop with their own Claude login.
_Avoid_: user, operator, developer

**Target**:
Any GitHub repository the factory is pointed at to build its issues.
_Avoid_: project (when it means a repo), client repo

**Factory repo**:
The repository that holds the factory's own code, skills and settings. It is separate from every target.
_Avoid_: factory copy (for the repo as a whole), platform

**Project folder**:
The founder's per-target folder on their laptop, holding the factory's own clone of the target, untracked files, settings and logs.
_Avoid_: workspace, workdir

**Locked setup content**:
The parts of a target that agents may never change: its agent setup files and the factory's own folders inside the target.
_Avoid_: protected files, read-only files

### The runner

**Runner**:
The factory's launcher and loop that claims issues, drives the agent runs and does every GitHub write.
_Avoid_: orchestrator, daemon, bot

**Session**:
One factory sitting, from starting the runner until it exits.
_Avoid_: run (for a whole sitting), job

**Agent session**:
Claude's saved, resumable conversation for one issue, kept so an interrupted issue can carry on.
_Avoid_: session (on its own), chat

**Run**:
One invocation of the agent: an implement, review, fix or conflict run.
_Avoid_: session, job, step (for the agent call)

**Pass**:
One trip through the merge flow for an issue. An issue gets at most three passes.
_Avoid_: attempt (for a merge trip), round

**Fix attempt**:
One run that tries to repair a failing check or failing CI, after which the check is run again.
_Avoid_: retry, repair

**Conflict attempt**:
One run that tries to resolve merge conflicts when the default branch is merged in.
_Avoid_: merge retry

**Preflight**:
The checks run before a session claims anything: the founder's laptop, and when given a target, the target itself.
_Avoid_: health check, readiness check

**Onboarding**:
Preparing a founder's laptop, or a target, for the factory. Onboarding never overwrites a founder's own files.
_Avoid_: setup (on its own, since targets also have a setup command), install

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
A session's hold on one issue, taken before work starts and given up when the issue merges, fails or is released.
_Avoid_: lock (for the claim itself), reservation

**Claim lock**:
The shared lock that decides which session wins a claim on an issue. Only one session can hold it per issue.
_Avoid_: claim (for the lock), mutex

**Merge lock**:
The shared lock that lets one merge flow run at a time for a target. It is a lease that another session may take over when its holder goes quiet.
_Avoid_: merge mutex, merge queue

**Merge flow**:
The steps from an open draft pull request to a squash merge: merge in the default branch, run the check and CI, and merge.
_Avoid_: merge step, integration

**Failed work**:
Work that ends without a merge because a run timed out, a check or CI stayed red after its fix attempt, a conflict could not be resolved, or a required human approval is missing.
_Avoid_: broken work, error

**Interruption**:
A stop that is not the issue's fault: a usage limit, an error from Claude, a runner or network error, or a founder's own stop.
_Avoid_: failure, crash

**Release**:
Giving an issue back to the queue after an interruption or a manual command, with its claim lock and any merge lock removed.
_Avoid_: unclaim, abandon

**Recovery**:
Finding and clearing what a dead session left behind, such as a claim, leftover processes or stale git lock files, before a session claims anything new.
_Avoid_: cleanup (for recovery), repair

**Saved work**:
The commits and working copy kept for an issue that was interrupted, so the same laptop can resume it.
_Avoid_: cache, draft

**Ready for human**:
The outcome for an issue whose work the factory will not finish, handed to a founder.
The outcome is labelled `agent:blocked`.
_Avoid_: failed (on its own)

**Needs info**:
The outcome for an issue that is missing its contract or whose text the agent finds unclear, handed back to its author.
_Avoid_: incomplete, invalid

### Limits

**Usage window**:
Claude's five-hour or weekly limit on a founder's account, which the session reads before claiming and may hit during a run.
_Avoid_: quota (on its own), limit (on its own)
