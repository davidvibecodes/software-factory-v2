// The GitHub boundary. The runner is the only code that writes to GitHub.
// Production code implements this with the founder's gh login. Tests use FakeGitHub.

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
  comments: Comment[];
}

export interface GitHubPort {
  listIssues(): Promise<Issue[]>;
  getIssue(number: number): Promise<Issue>; // throws when the issue cannot be read
  createRefIfAbsent(ref: string, sha: string): Promise<boolean>;
  deleteRef(ref: string): Promise<void>;
  assign(number: number, user: string): Promise<void>;
  setLabels(number: number, add: string[], remove: string[]): Promise<void>;
  comment(number: number, body: string): Promise<void>;
}
