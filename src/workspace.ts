// The git boundary: one issue's working copy. Production code runs git and the target's commands.
// Tests use FakeWorkspace.

export type CheckResult = "green" | "red";

export interface WorkspacePort {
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
