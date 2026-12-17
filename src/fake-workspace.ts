import type { FakeGitHub } from "./fake-github.js";
import type { CheckResult, WorkspacePort } from "./workspace.js";

// In-memory working copy. Each list is a script consumed in order, with a quiet default once empty.
export class FakeWorkspace implements WorkspacePort {
  readonly path = "/wc/3";
  setupResult: CheckResult = "green";
  created = false;
  creations = 0;
  issueText = "";
  conflicts: boolean[] = [];
  unresolved = false;
  dropped: string[] = [];
  changes = true;
  // Above the default review threshold, so the review run happens as it always did in these tests.
  lines = 1000;
  checkOutputText = "check output";
  checks: CheckResult[] = [];
  defaultBranchCheck: CheckResult = "green";
  rejectPush = false;
  removed = false;
  merges = 0;
  pushed = 0;
  onCheck: () => Promise<void> = async () => {};

  constructor(private readonly gh: FakeGitHub) {}

  async create(_branch: string) {
    this.created = true;
    this.creations++;
    this.removed = false;
    return this.setupResult;
  }

  // The issue branch is there already, so this is not counted as a new working copy.
  async attach(_branch: string) {
    this.created = true;
    this.removed = false;
    return this.setupResult;
  }

  async exists() {
    return this.created && !this.removed;
  }

  async writeIssueText(text: string) {
    this.issueText = text;
  }

  async mergeDefaultBranch() {
    this.merges++;
    // A merge left half done is reported as conflicts again.
    const conflicts = this.unresolved || (this.conflicts.shift() ?? false);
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

  async changedLines() {
    return this.lines;
  }

  lastCheckOutput(): string {
    return this.checkOutputText;
  }

  async runCheck(): Promise<CheckResult> {
    await this.onCheck();
    // Conflict markers would fail any check.
    return this.unresolved ? "red" : (this.checks.shift() ?? "green");
  }

  async runCheckOnDefaultBranch() {
    return this.defaultBranchCheck;
  }

  async pushWithLease() {
    return this.rejectPush ? null : `head-${++this.pushed}`;
  }

  async remove() {
    this.removed = true;
  }
}
