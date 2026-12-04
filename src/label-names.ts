import type { GitHubPort, Issue } from "./github.js";

// Translates between the runner's label names and the ones a target's triage doc gives.
export function withLabelNames(gh: GitHubPort, names: Record<string, string>): GitHubPort {
  const toTarget = (label: string) => names[label] ?? label;
  const usual = new Map(Object.entries(names).map(([ours, theirs]) => [theirs, ours]));
  const read = (issue: Issue): Issue => ({ ...issue, labels: issue.labels.map((l) => usual.get(l) ?? l) });

  const overrides: Partial<GitHubPort> = {
    listIssues: async () => (await gh.listIssues()).map(read),
    getIssue: async (n) => read(await gh.getIssue(n)),
    setLabels: (n, add, remove) => gh.setLabels(n, add.map(toTarget), remove.map(toTarget)),
  };
  return new Proxy(gh, {
    get(target, key) {
      if (key in overrides) return overrides[key as keyof GitHubPort];
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
