import type { InlineComment } from "./agent.js";
import type { CheckStatus, ClaimInfo, GitHubPort, Issue, LockInfo, MergeResult } from "./github.js";

export interface Event {
  kind: "createRef" | "deleteRef" | "assign" | "setLabels" | "comment" | "unassign" | "updateRef";
  detail: string;
}

// In-memory GitHub. Every write is recorded in `events`, so tests can check what the runner did.
export class FakeGitHub implements GitHubPort {
  readonly events: Event[] = [];
  readonly refs = new Map<string, string>();
  readonly comments: { number: number; body: string }[] = [];
  readonly readyPrs: number[] = [];
  readonly merged: { pr: number; head: string }[] = [];
  readonly deletedBranches: string[] = [];
  readonly pullRequests: { number: number; branch: string; body: string }[] = [];
  readonly reviews: { pr: number; summary: string; inline: InlineComment[] }[] = [];
  // Scripts consumed in order, with a quiet default once empty.
  checkScript: CheckStatus[] = [];
  mergeScript: MergeResult[] = [];
  baseScript: string[] = []; // successive answers for the default branch head
  private base = "base-1";
  readonly closedPrs: number[] = [];
  // Every pull request counts as approved unless a test turns this off.
  autoApprove = true;
  readonly approvedPrs = new Set<number>();
  readonly titles = new Map<number, string>();
  writerPrs: { issue: number; branch: string }[] = [];
  private readonly claimCommits = new Map<string, ClaimInfo>();
  private readonly lockCommits = new Map<string, LockInfo>();
  private readonly issues = new Map<number, Issue>();

  constructor(issues: Issue[] = []) {
    for (const issue of issues) this.issues.set(issue.number, structuredClone(issue));
  }

  async listIssues(): Promise<Issue[]> {
    return [...this.issues.values()].map((i) => structuredClone(i));
  }

  async getIssue(number: number): Promise<Issue> {
    const issue = this.issues.get(number);
    if (!issue) throw new Error(`issue #${number} cannot be read`);
    return structuredClone(issue);
  }

  async createRefIfAbsent(ref: string, sha: string): Promise<boolean> {
    if (this.refs.has(ref)) return false;
    this.refs.set(ref, sha);
    this.events.push({ kind: "createRef", detail: ref });
    return true;
  }

  async deleteRef(ref: string): Promise<void> {
    this.refs.delete(ref);
    this.events.push({ kind: "deleteRef", detail: ref });
  }

  async assign(number: number, user: string): Promise<void> {
    this.mutate(number).assignees.push(user);
    this.events.push({ kind: "assign", detail: `#${number} ${user}` });
  }

  async setLabels(number: number, add: string[], remove: string[]): Promise<void> {
    const issue = this.mutate(number);
    issue.labels = issue.labels.filter((l) => !remove.includes(l)).concat(add.filter((l) => !issue.labels.includes(l)));
    this.events.push({ kind: "setLabels", detail: `#${number} +${add.join(",")} -${remove.join(",")}` });
  }

  async comment(number: number, body: string): Promise<void> {
    this.issues.get(number)?.comments.push({ author: "factory", authorPermission: "admin", body });
    this.comments.push({ number, body });
    this.events.push({ kind: "comment", detail: `#${number}` });
  }

  async unassign(number: number, user: string): Promise<void> {
    const issue = this.mutate(number);
    issue.assignees = issue.assignees.filter((a) => a !== user);
    this.events.push({ kind: "unassign", detail: `#${number} ${user}` });
  }

  async listRefs(prefix: string): Promise<string[]> {
    return [...this.refs.keys()].filter((r) => r.startsWith(prefix));
  }

  async readRef(ref: string): Promise<string | null> {
    return this.refs.get(ref) ?? null;
  }

  async updateRef(ref: string, expected: string, next: string): Promise<boolean> {
    if (this.refs.get(ref) !== expected) return false;
    this.refs.set(ref, next);
    this.events.push({ kind: "updateRef", detail: ref });
    return true;
  }

  async deleteRefIfMatches(ref: string, expected: string): Promise<boolean> {
    if (this.refs.get(ref) !== expected) return false;
    await this.deleteRef(ref);
    return true;
  }

  async createLockCommit(info: LockInfo): Promise<string> {
    const sha = `lock-${this.lockCommits.size + 1}`;
    this.lockCommits.set(sha, { ...info });
    return sha;
  }

  async readLockCommit(sha: string): Promise<LockInfo> {
    const info = this.lockCommits.get(sha);
    if (!info) throw new Error(`lock commit ${sha} cannot be read`);
    return { ...info };
  }

  async defaultBranchSha(): Promise<string> {
    this.base = this.baseScript.shift() ?? this.base;
    return this.base;
  }

  async checkStatus(_head: string): Promise<CheckStatus> {
    return this.checkScript.shift() ?? "green";
  }

  async markReady(pr: number): Promise<void> {
    this.readyPrs.push(pr);
  }

  async squashMerge(pr: number, head: string): Promise<MergeResult> {
    const result = this.mergeScript.shift() ?? "merged";
    if (result === "merged") this.merged.push({ pr, head });
    return result;
  }

  async deleteBranch(branch: string): Promise<void> {
    this.deletedBranches.push(branch);
  }

  async createClaimCommit(info: ClaimInfo): Promise<string> {
    const sha = `claim-${this.claimCommits.size + 1}`;
    this.claimCommits.set(sha, { ...info });
    return sha;
  }

  async readClaimCommit(sha: string): Promise<ClaimInfo> {
    const info = this.claimCommits.get(sha);
    if (!info) throw new Error(`claim commit ${sha} cannot be read`);
    return { ...info };
  }

  // Test helper: a person approves a pull request.
  approve(pr: number): void {
    this.approvedPrs.add(pr);
  }

  async approved(pr: number): Promise<boolean> {
    return this.autoApprove || this.approvedPrs.has(pr);
  }

  async closePr(pr: number): Promise<void> {
    this.closedPrs.push(pr);
  }

  async openWriterPrCloses() {
    return structuredClone(this.writerPrs);
  }

  async findPr(branch: string): Promise<number | null> {
    return this.pullRequests.find((p) => p.branch === branch && !this.closedPrs.includes(p.number))?.number ?? null;
  }

  async createDraftPr(branch: string, _title: string, body: string): Promise<number> {
    const number = 100 + this.pullRequests.length;
    this.pullRequests.push({ number, branch, body });
    return number;
  }

  async reviewPr(pr: number, summary: string, inline: InlineComment[]): Promise<void> {
    this.reviews.push({ pr, summary, inline: structuredClone(inline) });
  }

  async findIssueByTitle(title: string): Promise<number | null> {
    return [...this.titles].find(([n, t]) => t === title && this.issues.get(n)?.state === "open")?.[0] ?? null;
  }

  async createIssue(title: string, body: string): Promise<number> {
    const number = Math.max(0, ...this.issues.keys()) + 1000;
    this.add({
      number, body, state: "open", stateReason: null, labels: [], assignees: [],
      authorPermission: "write", blockedBy: [], comments: [],
    });
    this.titles.set(number, title);
    return number;
  }

  // Test helper: a new issue appears.
  add(issue: Issue): void {
    this.issues.set(issue.number, structuredClone(issue));
  }

  // Test helper: change an issue as a person would, between the runner's steps.
  personEdit(number: number, change: (issue: Issue) => void): void {
    change(this.mutate(number));
  }

  private mutate(number: number): Issue {
    const issue = this.issues.get(number);
    if (!issue) throw new Error(`issue #${number} cannot be read`);
    return issue;
  }
}
