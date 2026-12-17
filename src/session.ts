import { createHash } from "node:crypto";
import type { AgentProvider, RunKind } from "./agent.js";
import { blockingState, claimApproved, claimIssue, selectNextIssue } from "./claim.js";
import type { Clock } from "./clock.js";
import { FACTORY_MARKER } from "./factory-comment.js";
import { pendingHandover, resumedProgress } from "./handover.js";
import type { InterruptionLedger } from "./interruptions.js";
import type { GitHubPort, Issue } from "./github.js";
import { guardIsLive } from "./guard.js";
import type { Host } from "./host.js";
import { interrupt, type ReleaseCause } from "./interrupt.js";
import { MARKER_CYCLE_MS, type Marker, type MarkerState } from "./marker.js";
import { needsInfo, readyForHuman } from "./outcomes.js";
import { newProgress } from "./progress.js";
import { postReport, renderPosted, renderReport } from "./report.js";
import { branchFor, mergeApproved, runIssue, type IssueOutcome } from "./run-issue.js";
import { readRunOutput } from "./run-output.js";
import type { SyncCopies } from "./repo-sync.js";
import type { IssueState, StateStore } from "./state.js";
import type { WorkspacePort } from "./workspace.js";

const WEEKLY_LIMIT = 0.85; // the default, when the founder has not chosen one

export interface SessionDeps {
  gh: GitHubPort;
  agent: AgentProvider;
  clock: Clock;
  state: StateStore;
  host: Host;
  workspaceFor: (issueNumber: number) => WorkspacePort;
  redact: (text: string) => string;
  logs?: {
    deleteOld(): Promise<void>;
    raw(issueNumber: number, kind: RunKind, lines: string[]): Promise<void>;
  };
  print?: (line: string) => void; // one line per step
  saveReport?: (text: string) => Promise<void>;
  ciWaitMs?: number;
  presence?: PresenceDeps;
  // Keeps the laptop's copies current. Called only between runs, so a copy never changes under a worker.
  copies?: SyncCopies;
  // The interruption counts shared by every laptop, from the state repository.
  ledger?: InterruptionLedger;
  // Changed lines above which a review run follows the implement run. Default 400.
  reviewLines?: number;
}

// This founder's presence marker. The publisher writes it; the target and version go in its record.
export interface PresenceDeps {
  publisher: { heartbeat(marker: Marker): Promise<boolean>; release(): Promise<void> };
  target: string;
  factoryVersion: string;
}

export interface SessionOptions {
  founder: string;
  laptop: string;
  sessionId: string;
  maxIssues?: number;
  weeklyUse?: number; // 0 to 1, when already known before the first run
  weeklyLimit?: number; // 0 to 1: stop claiming at this weekly usage, 85% by default
  stopRequested?: () => Promise<boolean>; // asked between issues
  // Monitor mode: stay up when the queue is empty, and check again on every cycle instead of ending.
  watch?: boolean;
  cycleMs?: number; // the check interval in monitor mode, the monitor cycle by default
}

export interface SessionReport {
  stopped: string;
  issues: { number: number; outcome: IssueOutcome["kind"] | "skipped"; reason?: string; dropped: string[] }[];
  savedWork: number[];
  runs: { issue: number; kind: RunKind; tokens: number | undefined }[];
  windows: { start: Record<string, number>; end: Record<string, number> };
  text: string; // the rendered report, with secrets removed
}

// An issue's text and comments, ignoring the factory's own comments.
export function textHash(issue: Issue): string {
  const comments = issue.comments.filter((c) => !c.body.includes(FACTORY_MARKER)).map((c) => c.body);
  return createHash("sha256").update(JSON.stringify([issue.body, comments])).digest("hex");
}

const CAUSE_TEXT: Record<ReleaseCause, string> = {
  "usage-limit": "interrupted by a usage limit",
  error: "interrupted by an error",
  "founder-stop": "stopped by the founder",
  "dead-session": "interrupted by a dead session",
  "default-branch-red": "the default branch is red",
};

// What the next claim is for: a new issue to build, or an approved pull request to merge.
type Job =
  | { kind: "build"; issue: Issue }
  | { kind: "resume"; issue: Issue; branch: string }
  | { kind: "merge"; issue: Issue; branch: string };

export async function runSession(deps: SessionDeps, options: SessionOptions): Promise<SessionReport> {
  const { gh, state, host } = deps;
  const first = await state.read();
  if (await guardIsLive(first.guard, host)) throw new Error("a session is already running for this target");
  first.guard = { pid: host.pid, bootId: await host.bootId() };
  await state.write(first);

  let weeklyUse = options.weeklyUse;
  const print = deps.print ?? (() => {});
  const report: SessionReport = {
    stopped: "",
    issues: [],
    savedWork: [],
    runs: [],
    windows: { start: {}, end: {} },
    text: "",
  };
  const record = (entry: SessionReport["issues"][number]): void => {
    // A monitor meets the same skipped issue again on every cycle.
    if (report.issues.some((i) => i.number === entry.number && i.outcome === entry.outcome && i.reason === entry.reason)) {
      return;
    }
    report.issues.push(entry);
    print(`#${entry.number}: ${entry.outcome}${entry.reason ? ` (${entry.reason})` : ""}`);
  };

  // The marker is written at start, at each change of state and on every cycle, and removed on a clean exit.
  // A marker that cannot be written never ends the session: the monitor carries on and says so.
  let markerState: MarkerState = "idle";
  const sessionStart = deps.clock.now();
  const heartbeat = async (): Promise<void> => {
    if (!deps.presence) return;
    try {
      const { publisher, target, factoryVersion } = deps.presence;
      const ok = await publisher.heartbeat({
        founder: options.founder,
        target,
        state: markerState,
        heartbeat: deps.clock.now(),
        sessionStart,
        weeklyUsage: weeklyUse === undefined ? null : Math.round(weeklyUse * 100),
        threshold: (options.weeklyLimit ?? WEEKLY_LIMIT) * 100,
        factoryVersion,
      });
      if (!ok) print("the presence marker was moved by another write and is not being updated");
    } catch (error) {
      print(`the presence marker was not updated: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const setMarkerState = async (state: MarkerState): Promise<void> => {
    markerState = state;
    await heartbeat();
  };
  const stopHeartbeats = deps.clock.every(MARKER_CYCLE_MS, heartbeat);

  // Every run is cleaned up after, logged, and watched for the usage figures a Claude call reports.
  const agent: AgentProvider = {
    run: async (n, workingCopy, kind = "implement", resume, onSession) => {
      print(`#${n}: ${kind} run`);
      let result;
      try {
        result = await deps.agent.run(n, workingCopy, kind, resume, onSession);
      } finally {
        await host.stopTaggedProcesses();
      }
      await deps.logs?.raw(n, kind, result.output);
      const output = readRunOutput(result.output);
      weeklyUse = output.weeklyUse ?? weeklyUse;
      for (const [name, used] of Object.entries(output.windows)) {
        report.windows.start[name] ??= used;
        report.windows.end[name] = used;
      }
      report.runs.push({ issue: n, kind, tokens: output.tokens });
      return result;
    },
  };

  const seen = new Set<number>();
  let claimed = 0;

  const update = async (n: number, change: (record: IssueState) => void): Promise<void> => {
    const local = await state.read();
    const record = (local.issues[n] ??= { textHash: "", interruptions: 0 });
    change(record);
    await state.write(local);
  };
  const forget = async (n: number): Promise<void> => {
    const local = await state.read();
    delete local.issues[n];
    await state.write(local);
  };

  const recover = async (): Promise<void> => {
    const held = Object.entries((await state.read()).issues).filter(([, r]) => r.claimSha);
    if (!held.length) return;
    await host.stopTaggedProcesses();
    await host.removeStaleGitLocks();
    for (const [n] of held) await interrupt(deps, Number(n), "dead-session");
  };

  // A released issue with saved work comes first, if it is still free and unchanged.
  const savedIssue = async (): Promise<Issue | undefined> => {
    for (const [key, record] of Object.entries((await state.read()).issues)) {
      const n = Number(key);
      if (!record.progress || record.claimSha || seen.has(n)) continue;
      const issue = await gh.getIssue(n).catch(() => undefined);
      if (!issue || issue.state !== "open" || issue.assignees.length || !issue.labels.includes("ready-for-agent")) {
        continue;
      }
      if (textHash(issue) !== record.textHash) continue;
      // A blocked one is left to queue selection, which reports why.
      if (!issue.openSubIssues && !(await blockingState(gh, issue))) return issue;
    }
    return undefined;
  };

  // The factory's own draft for an issue with saved work here does not count against it.
  const closedByOthers = async (): Promise<Set<number>> => {
    const { issues } = await state.read();
    const others: number[] = [];
    for (const pr of await gh.openWriterPrCloses()) {
      // The factory's own draft for saved work here, or for work handed over, does not count against the issue.
      const own = issues[pr.issue]?.branch ?? branchFor(options.founder, pr.issue);
      if (issues[pr.issue]?.progress && pr.branch === own) continue;
      const issue = await gh.getIssue(pr.issue).catch(() => undefined);
      if (issue && pendingHandover(issue)?.branch === pr.branch) continue;
      others.push(pr.issue);
    }
    return new Set(others);
  };

  const nextIssue = async (): Promise<Issue | undefined> => {
    const saved = await savedIssue();
    if (saved) return saved;
    for (;;) {
      const next = await selectNextIssue(gh, {
        closedByOpenWriterPr: await closedByOthers(),
        exclude: seen,
      });
      if (next.kind === "none") return undefined;
      if (next.kind === "claimable") return next.issue;
      seen.add(next.issue.number);
      if (next.kind === "needs-info") await needsInfo(gh, next.issue.number, next.reason, { claimed: false });
      record({
        number: next.issue.number,
        outcome: next.kind === "needs-info" ? "needs-info" : "skipped",
        reason: next.reason,
        dropped: [],
      });
    }
  };

  // An issue whose pull request a person has approved since it started waiting. Its merge-only pass comes first.
  const nextApproved = async (): Promise<{ issue: Issue; branch: string } | undefined> => {
    for (const issue of await gh.listIssues()) {
      if (issue.state !== "open" || !issue.labels.includes("awaiting-review") || seen.has(issue.number)) continue;
      // The assignee's branch holds the work, and the assignee stays on the issue while the pull request waits.
      const founder = issue.assignees[0];
      if (!founder) continue;
      // A handed-over issue's pull request is on the branch its handover names, not on the resuming founder's.
      const branch = pendingHandover(issue)?.branch ?? branchFor(founder, issue.number);
      const pr = await gh.findPr(branch);
      if (pr === null) {
        const reason = "its pull request was closed before it merged";
        await readyForHuman(gh, issue.number, reason);
        record({ number: issue.number, outcome: "ready-for-human", reason, dropped: [] });
        continue;
      }
      if (await gh.approved(pr)) return { issue, branch };
    }
    return undefined;
  };

  // An issue whose handover is pending: a founder's session resumes its branch with a fresh claim.
  const nextHandover = async (): Promise<{ issue: Issue; branch: string } | undefined> => {
    for (const issue of await gh.listIssues()) {
      const handed = pendingHandover(issue);
      if (
        !handed ||
        issue.state !== "open" ||
        !issue.labels.includes("ready-for-agent") ||
        issue.assignees.length ||
        issue.openSubIssues ||
        seen.has(issue.number)
      ) {
        continue;
      }
      // The issue text changed since the handover, so the handed-over work is out of date: a person decides.
      if (handed.textHash !== textHash(issue)) {
        const reason = "its text changed after the handover";
        await readyForHuman(gh, issue.number, reason);
        record({ number: issue.number, outcome: "ready-for-human", reason, dropped: [] });
        continue;
      }
      if (!(await blockingState(gh, issue))) return { issue, branch: handed.branch };
    }
    return undefined;
  };

  const nextJob = async (): Promise<Job | undefined> => {
    const approved = await nextApproved();
    if (approved) return { kind: "merge", ...approved };
    const handed = await nextHandover();
    if (handed) return { kind: "resume", ...handed };
    const issue = await nextIssue();
    return issue ? { kind: "build", issue } : undefined;
  };

  const restartClean = async (n: number): Promise<void> => {
    const pr = await gh.findPr((await state.read()).issues[n]?.branch ?? branchFor(options.founder, n));
    if (pr !== null) await gh.closePr(pr);
    const ws = deps.workspaceFor(n);
    if (await ws.exists()) await ws.remove();
    await update(n, (r) => (r.progress = newProgress()));
  };

  const work = async (n: number): Promise<IssueOutcome> => {
    const ws = deps.workspaceFor(n);
    const attempt = async (): Promise<IssueOutcome> => {
      const current = (await state.read()).issues[n]!;
      const progress = current.progress!;
      const save = () => update(n, (r) => (r.progress = structuredClone(progress)));
      try {
        return await runIssue(
          {
            gh, ws, agent, clock: deps.clock, sessionId: options.sessionId,
            redact: deps.redact, ciWaitMs: deps.ciWaitMs,
          },
          {
            issueNumber: n,
            founder: options.founder,
            progress,
            save,
            resumeFrom: current.branch,
            reviewLines: deps.reviewLines,
          },
        );
      } finally {
        await save();
      }
    };
    const outcome = await attempt();
    if (outcome.kind !== "resume-failed") return outcome;
    await restartClean(n);
    return attempt();
  };

  // Waits for the next check of the queue, noticing a stop request meanwhile.
  const waitToCheck = async (ms: number): Promise<void> => {
    const until = deps.clock.now() + ms;
    while (deps.clock.now() < until && !(await options.stopRequested?.())) {
      await deps.clock.sleep(Math.min(30_000, until - deps.clock.now()));
    }
  };

  // Saved here and posted to the target. A failure to post never fails the session.
  const publish = async (): Promise<void> => {
    report.savedWork = Object.entries((await state.read()).issues)
      .filter(([, r]) => r.progress?.started)
      .map(([n]) => Number(n));
    report.text = deps.redact(renderReport(report));
    print(report.text);
    await deps.saveReport?.(report.text);
    // Only a session that claimed or resumed an issue posts.
    // What GitHub receives is the outcome only, redacted; the saved report keeps the rest.
    if (claimed) {
      await postReport(gh, deps.redact(renderPosted(report))).catch((error) => print(`the report was not posted: ${error}`));
    }
  };

  const loop = async (): Promise<string> => {
    await deps.logs?.deleteOld();
    await recover();
    for (;;) {
      if (await options.stopRequested?.()) return "stopped by the founder";
      const limit = options.weeklyLimit ?? WEEKLY_LIMIT;
      if (weeklyUse !== undefined && weeklyUse >= limit) {
        return `the weekly usage window is at ${Math.round(limit * 100)}% or more`;
      }
      if (options.maxIssues !== undefined && claimed >= options.maxIssues) return "the issue limit was reached";

      for (const line of (await deps.copies?.syncIfDue()) ?? []) print(line);
      await setMarkerState("idle");
      const job = await nextJob();
      if (!job) {
        if (!options.watch) return "the queue is drained";
        // A monitor stays up with an empty queue, and checks again on the next cycle, whatever is waiting for approval.
        await waitToCheck(options.cycleMs ?? MARKER_CYCLE_MS);
        seen.clear();
        continue;
      }
      const issue = job.issue;
      const n = issue.number;
      seen.add(n);
      const sha = await gh.createClaimCommit({
        founder: options.founder,
        laptop: options.laptop,
        sessionId: options.sessionId,
        since: deps.clock.now(),
      });
      const before = (await state.read()).issues[n];
      const hash = textHash(issue);
      // Written before the claim, so that a session that dies part way is still recovered.
      await update(n, (r) => {
        r.claimSha = sha;
        r.founder = options.founder;
        r.sessionId = options.sessionId;
        r.approved = job.kind === "merge";
      });
      const claim =
        job.kind === "merge" ? await claimApproved(gh, n, sha) : await claimIssue(gh, issue, options.founder, sha);
      if (claim !== "claimed") {
        await update(n, (r) => {
          delete r.claimSha;
          delete r.approved;
        });
        continue;
      }
      claimed++;
      print(`#${n}: ${job.kind === "merge" ? "approved, merging" : "claimed"}`);
      await setMarkerState("claimed");

      try {
        if (job.kind === "resume") {
          // Its implement run and review were done before the handover, so the resume starts at the check.
          await update(n, (r) => {
            r.textHash = hash;
            r.branch = job.branch;
            r.progress = resumedProgress();
          });
        }
        if (job.kind === "build") {
          const stale =
            before?.progress && (before.textHash !== hash || (before.progress.started && !(await deps.workspaceFor(n).exists())));
          if (stale) await restartClean(n);
          await update(n, (r) => {
            r.textHash = hash;
            r.progress ??= newProgress();
          });
        }

        const outcome =
          job.kind !== "merge"
            ? await work(n)
            : await mergeApproved(
                {
                  gh,
                  ws: deps.workspaceFor(n),
                  agent,
                  clock: deps.clock,
                  sessionId: options.sessionId,
                  redact: deps.redact,
                  ciWaitMs: deps.ciWaitMs,
                },
                { issueNumber: n, branch: job.branch },
              );
        const reason = "reason" in outcome ? outcome.reason : undefined;
        record({ number: n, outcome: outcome.kind, reason, dropped: outcome.dropped });
        if (outcome.kind === "interrupted" || outcome.kind === "default-branch-red") {
          const cause = outcome.kind === "interrupted" ? outcome.cause : "default-branch-red";
          await interrupt(deps, n, cause);
          return CAUSE_TEXT[cause];
        }
        if (outcome.kind === "resume-failed") throw new Error("a clean restart failed to start");
        // Waiting for approval starts from a fresh working copy later; the claim is already given up.
        if (outcome.kind === "awaiting-review") await deps.workspaceFor(n).remove();
        await forget(n);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        record({ number: n, outcome: "interrupted", reason, dropped: [] });
        // If GitHub cannot be reached, the next start recovers the release.
        await interrupt(deps, n, "error").catch(() => {});
        return CAUSE_TEXT.error;
      }
    }
  };

  try {
    report.stopped = await loop().catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      return `stopped by an error: ${message}`;
    });
    await publish();
    return report;
  } finally {
    stopHeartbeats();
    await deps.presence?.publisher.release().catch(() => {});
    const local = await state.read();
    delete local.guard;
    await state.write(local);
  }
}
