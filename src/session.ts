import { createHash } from "node:crypto";
import type { AgentProvider } from "./agent.js";
import { claimIssue, parseBlockedBy, selectNextIssue } from "./claim.js";
import type { Clock } from "./clock.js";
import { FACTORY_MARKER } from "./factory-comment.js";
import type { GitHubPort, Issue } from "./github.js";
import { guardIsLive } from "./guard.js";
import type { Host } from "./host.js";
import { interrupt, type ReleaseCause } from "./interrupt.js";
import { needsInfo } from "./outcomes.js";
import { newProgress } from "./progress.js";
import { branchFor, runIssue, type IssueOutcome } from "./run-issue.js";
import { readRunOutput } from "./run-output.js";
import type { IssueState, StateStore } from "./state.js";
import type { WorkspacePort } from "./workspace.js";

const WEEKLY_STOP = 0.85;

export interface SessionDeps {
  gh: GitHubPort;
  agent: AgentProvider;
  clock: Clock;
  state: StateStore;
  host: Host;
  workspaceFor: (issueNumber: number) => WorkspacePort;
  redact: (text: string) => string;
}

export interface SessionOptions {
  founder: string;
  laptop: string;
  sessionId: string;
  maxIssues?: number;
  weeklyUse?: number; // 0 to 1, when already known before the first run
  stopRequested?: () => Promise<boolean>; // asked between issues
}

export interface SessionReport {
  stopped: string;
  issues: { number: number; outcome: IssueOutcome["kind"] | "skipped"; reason?: string; dropped: string[] }[];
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

export async function runSession(deps: SessionDeps, options: SessionOptions): Promise<SessionReport> {
  const { gh, state, host } = deps;
  const first = await state.read();
  if (await guardIsLive(first.guard, host)) throw new Error("a session is already running for this target");
  first.guard = { pid: host.pid, bootId: await host.bootId() };
  await state.write(first);

  let weeklyUse = options.weeklyUse;
  // Every run's output is watched for the weekly figure, which only appears after a Claude call.
  const agent: AgentProvider = {
    run: async (...args) => {
      const result = await deps.agent.run(...args);
      weeklyUse = readRunOutput(result.output).weeklyUse ?? weeklyUse;
      return result;
    },
  };

  const report: SessionReport = { stopped: "", issues: [] };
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
      const blockers = [...issue.blockedBy, ...parseBlockedBy(issue.body)];
      const open = await Promise.all(blockers.map(async (b) => (await gh.getIssue(b)).state === "open"));
      if (!open.includes(true)) return issue;
    }
    return undefined;
  };

  // The factory's own draft for an issue with saved work here does not count against it.
  const closedByOthers = async (): Promise<Set<number>> => {
    const { issues } = await state.read();
    const others = (await gh.openWriterPrCloses()).filter(
      (pr) => !(issues[pr.issue]?.progress && pr.branch === branchFor(options.founder, pr.issue)),
    );
    return new Set(others.map((pr) => pr.issue));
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
      report.issues.push({
        number: next.issue.number,
        outcome: next.kind === "needs-info" ? "needs-info" : "skipped",
        reason: next.reason,
        dropped: [],
      });
    }
  };

  const restartClean = async (n: number): Promise<void> => {
    const pr = await gh.findPr(branchFor(options.founder, n));
    if (pr !== null) await gh.closePr(pr);
    const ws = deps.workspaceFor(n);
    if (await ws.exists()) await ws.remove();
    await update(n, (r) => (r.progress = newProgress()));
  };

  const work = async (n: number): Promise<IssueOutcome> => {
    const ws = deps.workspaceFor(n);
    const attempt = async (): Promise<IssueOutcome> => {
      const progress = (await state.read()).issues[n]!.progress!;
      const save = () => update(n, (r) => (r.progress = structuredClone(progress)));
      try {
        return await runIssue(
          { gh, ws, agent, clock: deps.clock, sessionId: options.sessionId, redact: deps.redact },
          { issueNumber: n, founder: options.founder, progress, save },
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

  const loop = async (): Promise<string> => {
    await recover();
    for (;;) {
      if (await options.stopRequested?.()) return "stopped by the founder";
      if (weeklyUse !== undefined && weeklyUse >= WEEKLY_STOP) return "the weekly usage window is at 85% or more";
      if (options.maxIssues !== undefined && claimed >= options.maxIssues) return "the issue limit was reached";

      const issue = await nextIssue();
      if (!issue) return "the queue is drained";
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
      });
      if ((await claimIssue(gh, issue, options.founder, sha)) !== "claimed") {
        await update(n, (r) => delete r.claimSha);
        continue;
      }
      claimed++;

      try {
        const stale =
          before?.progress && (before.textHash !== hash || (before.progress.started && !(await deps.workspaceFor(n).exists())));
        if (stale) await restartClean(n);
        await update(n, (r) => {
          r.textHash = hash;
          r.progress ??= newProgress();
        });

        const outcome = await work(n);
        const reason = "reason" in outcome ? outcome.reason : undefined;
        report.issues.push({ number: n, outcome: outcome.kind, reason, dropped: outcome.dropped });
        if (outcome.kind === "interrupted" || outcome.kind === "default-branch-red") {
          const cause = outcome.kind === "interrupted" ? outcome.cause : "default-branch-red";
          await interrupt(deps, n, cause);
          return CAUSE_TEXT[cause];
        }
        if (outcome.kind === "resume-failed") throw new Error("a clean restart failed to start");
        await forget(n);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        report.issues.push({ number: n, outcome: "interrupted", reason, dropped: [] });
        // If GitHub cannot be reached, the next start recovers the release.
        await interrupt(deps, n, "error").catch(() => {});
        return CAUSE_TEXT.error;
      }
    }
  };

  try {
    report.stopped = await loop();
    return report;
  } finally {
    const local = await state.read();
    delete local.guard;
    await state.write(local);
  }
}
