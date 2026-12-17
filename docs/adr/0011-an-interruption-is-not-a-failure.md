# An interruption is not a failure

A usage limit, an error exit from Claude, a runner or network error and a founder's own stop are interruptions. An interruption releases the claim and any merge lock, keeps the saved work and ends the worker, and it uses no fix attempt, conflict attempt or merge pass. The laptop that holds the saved work resumes the same Claude session in the same working copy when it can. Saved work with significant progress may instead be handed over to another founder (see below).

The interruption count is per issue across all founders' laptops, and it is kept in the state repository (ADR 0014). Only the third interruption on one issue sends it to `ready-for-human`. A usage limit is not counted, and neither is a founder's own stop. A 60-minute agent time limit is failed work, not an interruption. A usage limit is recognised from Claude's own rate-limit event, not from error text.

Each founder has their own weekly usage threshold, set on their laptop. No new claim starts once the weekly window reaches it. The threshold is what keeps saved work from being stranded for lack of quota, so handover is needed only in the rare case that remains.

Handover: saved work is handed to another founder only when the implement run finished and the check passed on the saved branch. Below that, the work is released for a clean restart. A handover is made with `factory release <issue> --handover`, and the receiving founder's session resumes the work from its branch with a fresh Claude session.

Amended 2026-12-14: the interruption count is per issue across laptops, the weekly threshold is per founder, and handover is allowed for saved work with significant progress.

## Considered Options

- Counting interruptions per laptop. Replaced because an issue that fails on every laptop could be retried nine times before it reached a human.
- Releasing saved work on a timer. Rejected because claims never expire by time (ADR 0004).
