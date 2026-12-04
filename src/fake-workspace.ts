import type { FakeGitHub } from "./fake-github.js";
import type { CheckResult, WorkspacePort } from "./workspace.js";

// In-memory working copy. Each list is a script consumed in order, with a quiet default once empty.
export class FakeWorkspace implements WorkspacePort {
  conflicts: boolean[] = [];
  unresolved = false;
  dropped: string[] = [];
  changes = true;
  checks: CheckResult[] = [];
  defaultBranchCheck: CheckResult = "green";
  rejectPush = false;
  removed = false;
  merges = 0;
  private pushes = 0;
  onCheck: () => Promise<void> = async () => {};

  constructor(private readonly gh: FakeGitHub) {}

  async mergeDefaultBranch() {
    this.merges++;
    const conflicts = this.conflicts.shift() ?? false;
    if (conflicts) this.unresolved = true;
    return { baseSha: await this.gh.defaultBranchSha(), conflicts };
  }

  async hasConflicts() {
    return this.unresolved;
  }

  async restoreLocked() {
    return [...this.dropped];
  }

  async hasChanges() {
    return this.changes;
  }

  async runCheck(): Promise<CheckResult> {
    await this.onCheck();
    return this.checks.shift() ?? "green";
  }

  async runCheckOnDefaultBranch() {
    return this.defaultBranchCheck;
  }

  async pushWithLease() {
    return this.rejectPush ? null : `head-${++this.pushes}`;
  }

  async remove() {
    this.removed = true;
  }
}
