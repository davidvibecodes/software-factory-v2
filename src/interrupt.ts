import type { InterruptCause } from "./agent-run.js";
import type { GitHubPort } from "./github.js";
import type { InterruptionLedger } from "./interruptions.js";
import { releaseMergeLockOf } from "./merge-lock.js";
import { awaitingReview, claimRef, readyForHuman } from "./outcomes.js";
import { requeue } from "./release.js";
import { branchFor, ensureDraftPr } from "./run-issue.js";
import type { StateStore } from "./state.js";
import type { WorkspacePort } from "./workspace.js";

const LIMIT = 3;

// "default-branch-red" is released like an interruption but is never held against the issue.
export type ReleaseCause = InterruptCause | "default-branch-red";

const COUNTED: ReadonlySet<string> = new Set<ReleaseCause>(["error", "dead-session"]);

export interface InterruptDeps {
  gh: GitHubPort;
  state: StateStore;
  workspaceFor: (issueNumber: number) => WorkspacePort;
  // The counts shared by every laptop. Without it, the count is this laptop's own.
  ledger?: InterruptionLedger;
}

// Releases a claimed issue, keeping its saved work. The third counted interruption hands it to a human.
// Safe to call again if GitHub could not be reached: the interruption is counted only once.
export async function interrupt(deps: InterruptDeps, issueNumber: number, cause: ReleaseCause): Promise<void> {
  const { gh, state } = deps;
  const local = await state.read();
  const record = local.issues[issueNumber];
  if (!record?.claimSha) return;
  // A merge-only pass goes back to waiting for approval: it is not requeued, and no interruption counts.
  if (record.approved) {
    if (record.sessionId) await releaseMergeLockOf(gh, record.sessionId);
    if ((await gh.readRef(claimRef(issueNumber))) === record.claimSha) await awaitingReview(gh, issueNumber);
    delete record.claimSha;
    delete record.approved;
    delete record.pendingCause;
    await state.write(local);
    return;
  }
  if (!record.pendingCause) {
    record.pendingCause = cause;
    // Counted once per claim, on whichever laptop it happened: a retry of this release never counts it again.
    if (COUNTED.has(cause)) {
      record.interruptions = deps.ledger
        ? await deps.ledger.record(issueNumber, record.claimSha)
        : record.interruptions + 1;
    }
    await state.write(local);
  }

  if (record.sessionId) await releaseMergeLockOf(gh, record.sessionId);
  const founder = record.founder!;
  const ours = (await gh.readRef(claimRef(issueNumber))) === record.claimSha;
  const open = (await gh.getIssue(issueNumber)).state === "open";

  if (ours && open && record.interruptions >= LIMIT && COUNTED.has(record.pendingCause)) {
    const ws = deps.workspaceFor(issueNumber);
    if ((record.progress?.commits ?? 0) > 0 && (await ws.exists())) {
      await ws.restoreLocked();
      if ((await ws.hasChanges()) && (await ws.pushWithLease()) !== null) {
        await ensureDraftPr(gh, record.branch ?? branchFor(founder, issueNumber), issueNumber);
      }
    }
    await readyForHuman(gh, issueNumber, `it was interrupted ${record.interruptions} times`);
    await deps.ledger?.clear(issueNumber);
    delete local.issues[issueNumber];
  } else {
    await requeue(gh, issueNumber, founder, record.claimSha);
    delete record.claimSha;
    delete record.pendingCause;
  }
  await state.write(local);
}
