import type { GitHubPort, Issue } from "./github.js";
import { isWriter } from "./issue-text.js";
import { pendingHandover } from "./handover.js";
import { claimRef } from "./outcomes.js";

export type Outcome =
  | { kind: "none" }
  | { kind: "claimable"; issue: Issue }
  | { kind: "needs-info"; issue: Issue; reason: string }
  | { kind: "skipped"; issue: Issue; reason: string };

const REQUIRED_HEADINGS = ["## What to build", "## Acceptance criteria", "## Seams"];

// Numbers listed under a "## Blocked by" section of the issue body.
export function parseBlockedBy(body: string): number[] {
  const match = body.match(/^## Blocked by\s*\n([\s\S]*?)(?=^## |(?![\s\S]))/m);
  if (!match) return [];
  return [...match[1].matchAll(/#(\d+)/g)].map((m) => Number(m[1]));
}

// The handoff contract: body headings, and an agent brief from a writer.
function contractProblem(issue: Issue): string | null {
  const missing = REQUIRED_HEADINGS.filter((h) => !issue.body.includes(h));
  if (missing.length) return `body is missing ${missing.join(", ")}`;
  const brief = issue.comments.some((c) => isWriter(c.authorPermission) && c.body.includes("Agent Brief"));
  if (!brief) return "no Agent Brief comment from a user with write access";
  return null;
}

export interface SelectOptions {
  // Issues that an open pull request by a writer says it closes.
  closedByOpenWriterPr: Set<number>;
  exclude?: Set<number>; // already dealt with by this session
}

export interface Blocking {
  kind: "open" | "not-planned" | "unreadable";
  reason: string;
}

// What still blocks an issue, from native dependencies and its "Blocked by" section; null when nothing does.
export async function blockingState(gh: GitHubPort, issue: Issue): Promise<Blocking | null> {
  let open: Blocking | null = null;
  let notPlanned: Blocking | null = null;
  for (const n of new Set([...issue.blockedBy, ...parseBlockedBy(issue.body)])) {
    let blocker: Issue;
    try {
      blocker = await gh.getIssue(n);
    } catch {
      return { kind: "unreadable", reason: `blocker #${n} cannot be read` };
    }
    if (blocker.state === "open") open = { kind: "open", reason: `waiting on open #${n}` };
    else if (blocker.stateReason === "not_planned") {
      notPlanned = { kind: "not-planned", reason: "a blocker was closed as not planned" };
    }
  }
  return notPlanned ?? open;
}

// Returns the next issue the session may claim, in queue order (lowest number first).
export async function selectNextIssue(gh: GitHubPort, opts: SelectOptions): Promise<Outcome> {
  const candidates = (await gh.listIssues())
    // A handed-over issue is resumed from its branch, never built again from scratch.
    .filter((i) => i.state === "open" && i.labels.includes("ready-for-agent") && i.assignees.length === 0 && !opts.exclude?.has(i.number) && pendingHandover(i) === null)
    .sort((a, b) => a.number - b.number);

  for (const issue of candidates) {
    if (opts.closedByOpenWriterPr.has(issue.number)) {
      return { kind: "skipped", issue, reason: "an open pull request by a writer closes it" };
    }
    if (!isWriter(issue.authorPermission)) {
      return { kind: "needs-info", issue, reason: "author does not have write access" };
    }
    const problem = contractProblem(issue);
    if (problem) return { kind: "needs-info", issue, reason: problem };

    // The factory works on leaf issues, not on a whole parent.
    if (issue.openSubIssues) continue;

    const blocking = await blockingState(gh, issue);
    if (blocking?.kind === "unreadable") return { kind: "needs-info", issue, reason: blocking.reason };
    if (blocking?.kind === "not-planned") return { kind: "skipped", issue, reason: blocking.reason };
    if (blocking) continue;
    return { kind: "claimable", issue };
  }
  return { kind: "none" };
}

export type ClaimResult = "claimed" | "lost" | "backed-off";

// The merge-only pass of an approved pull request: the claim alone, and the assignee stays as it is.
export async function claimApproved(gh: GitHubPort, issueNumber: number, sha: string): Promise<ClaimResult> {
  if (!(await gh.createRefIfAbsent(claimRef(issueNumber), sha))) return "lost";
  await gh.setLabels(issueNumber, ["agent:implement"], ["awaiting-review"]);
  return "claimed";
}

// Claim protocol: create the ref if absent (the winner), show the claim, re-read, back off if a person changed it.
export async function claimIssue(gh: GitHubPort, issue: Issue, founder: string, sha: string): Promise<ClaimResult> {
  const ref = claimRef(issue.number);
  if (!(await gh.createRefIfAbsent(ref, sha))) return "lost";

  await gh.assign(issue.number, founder);
  await gh.setLabels(issue.number, ["agent:implement"], ["ready-for-agent"]);

  const fresh = await gh.getIssue(issue.number);
  const stillOurs =
    fresh.assignees.length === 1 && fresh.assignees[0] === founder && fresh.labels.includes("agent:implement");
  if (!stillOurs) {
    await gh.deleteRef(ref);
    return "backed-off";
  }
  return "claimed";
}
