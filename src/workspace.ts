// The git boundary: one issue's working copy. Production code runs git and the target's commands.
// Tests use FakeWorkspace.

export type CheckResult = "green" | "red";

export interface WorkspacePort {
  readonly path: string;
  // A fresh working copy of the default branch with the setup command run in it.
  create(branch: string): Promise<CheckResult>;
  // The filtered issue text, in the file the agent is told to read.
  writeIssueText(text: string): Promise<void>;
  // Fetches the default branch and merges it into the issue branch. baseSha is the commit merged in.
  mergeDefaultBranch(): Promise<{ baseSha: string; conflicts: boolean }>;
  hasConflicts(): Promise<boolean>;
  // Restores locked setup content from the default branch and returns the paths whose changes were dropped.
  restoreLocked(): Promise<string[]>;
  // Whether the issue branch still differs from the default branch.
  hasChanges(): Promise<boolean>;
  runCheck(): Promise<CheckResult>;
  // Setup and check on the current default branch alone.
  runCheckOnDefaultBranch(): Promise<CheckResult>;
  // Returns the pushed head, or null when the lease was rejected.
  pushWithLease(): Promise<string | null>;
  remove(): Promise<void>;
}
