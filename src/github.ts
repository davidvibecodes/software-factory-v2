// The GitHub boundary. The runner is the only code that writes to GitHub.
// Production code implements this with the founder's gh login. Tests use FakeGitHub.

import type { InlineComment } from "./agent.js";

export type Permission = "admin" | "write" | "maintain" | "triage" | "read" | "none";

export interface Comment {
  author: string;
  authorPermission: Permission;
  body: string;
}

export interface Issue {
  number: number;
  body: string;
  state: "open" | "closed";
  stateReason: "completed" | "not_planned" | null;
  labels: string[];
  assignees: string[];
  authorPermission: Permission;
  blockedBy: number[]; // native dependencies, open or closed
  openSubIssues?: number;
  comments: Comment[];
}

export interface LockInfo {
  holder: string;
  expiresAt: number;
}

export interface ClaimInfo {
  founder: string;
  laptop: string;
  sessionId: string;
  since: number;
}

export type CheckStatus = "pending" | "green" | "red";
export type MergeResult = "merged" | "approval-required" | "head-moved" | "base-moved";

export interface GitHubPort {
  listIssues(): Promise<Issue[]>;
  getIssue(number: number): Promise<Issue>; // throws when the issue cannot be read
  createRefIfAbsent(ref: string, sha: string): Promise<boolean>;
  deleteRef(ref: string): Promise<void>;
  assign(number: number, user: string): Promise<void>;
  setLabels(number: number, add: string[], remove: string[]): Promise<void>;
  comment(number: number, body: string): Promise<void>; // issues and pull requests
  unassign(number: number, user: string): Promise<void>;

  readRef(ref: string): Promise<string | null>;
  // Both apply only if the ref still holds `expected`.
  updateRef(ref: string, expected: string, next: string): Promise<boolean>;
  deleteRefIfMatches(ref: string, expected: string): Promise<boolean>;
  // A new commit, unique to this call, that records who holds a lease and until when.
  createLockCommit(info: LockInfo): Promise<string>;
  readLockCommit(sha: string): Promise<LockInfo>;

  // A new commit, unique to this call, that records who holds a claim.
  createClaimCommit(info: ClaimInfo): Promise<string>;
  readClaimCommit(sha: string): Promise<ClaimInfo>;
  listRefs(prefix: string): Promise<string[]>;
  closePr(pr: number): Promise<void>; // keeps the branch
  findIssueByTitle(title: string): Promise<number | null>; // open issues only
  createIssue(title: string, body: string): Promise<number>;
  // One entry for each issue that an open pull request by a writer says it closes.
  openWriterPrCloses(): Promise<{ issue: number; branch: string }[]>;

  defaultBranchSha(): Promise<string>;
  // All checks on the head. A target with no CI is "green"; checks not yet registered are "pending".
  checkStatus(head: string): Promise<CheckStatus>;
  markReady(pr: number): Promise<void>;
  squashMerge(pr: number, head: string): Promise<MergeResult>;
  deleteBranch(branch: string): Promise<void>;
  findPr(branch: string): Promise<number | null>; // the open pull request for a branch
  createDraftPr(branch: string, title: string, body: string): Promise<number>;
  // Posted as a comment review: it neither approves nor requests changes.
  reviewPr(pr: number, summary: string, inline: InlineComment[]): Promise<void>;
  // True when a person has approved it, and no later review by that person has withdrawn the approval.
  approved(pr: number): Promise<boolean>;
}
