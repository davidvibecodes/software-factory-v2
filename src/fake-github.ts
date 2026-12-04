import type { GitHubPort, Issue } from "./github.js";

export interface Event {
  kind: "createRef" | "deleteRef" | "assign" | "setLabels" | "comment";
  detail: string;
}

// In-memory GitHub. Every write is recorded in `events`, so tests can check what the runner did.
export class FakeGitHub implements GitHubPort {
  readonly events: Event[] = [];
  readonly refs = new Map<string, string>();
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
    this.mutate(number).comments.push({ author: "factory", authorPermission: "admin", body });
    this.events.push({ kind: "comment", detail: `#${number}` });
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
