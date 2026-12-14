import { FakeLaptop, FakeProbes, FakeTarget } from "../src/fake-probes.js";
import type { Paths } from "../src/probes.js";
import { ALL_REPOS, PROGRESS_REPO, SKILLS_REPO, type SyncRecord } from "../src/repo-sync.js";

export const paths: Paths = {
  home: "/home/f",
  factoryRepo: "/factory",
  targetDir: "/home/f/.software-factory/o/r",
  progressCopy: "/home/f/.software-factory/progress",
  skillsCopy: "/home/f/.software-factory/skills",
  stateCopy: "/home/f/.software-factory/state",
  syncRecord: "/home/f/.software-factory/sync.json",
};
export const SKILLS = ["implement", "tdd"];

export const COMMANDS = "## Setup\n\n```bash\nnpm ci\n```\n\n## Check\n\n```bash\nnpm test\n```\n\n## Untracked files\n\n- `.env.test`\n";
export const TRIAGE = ["needs-triage", "needs-info", "ready-for-agent", "ready-for-human", "wontfix"]
  .map((l) => `| \`${l}\` | \`${l}\` | x |`)
  .join("\n");
export const LABELS = ["needs-triage", "needs-info", "ready-for-agent", "ready-for-human", "wontfix", "agent:implement", "agent:review", "agent:blocked", "awaiting-review"];

// What a successful sync leaves behind: both copies synced, and write access to all four repositories.
export function syncedRecord(now: number): SyncRecord {
  const copy = (commit: string) => ({ syncedAt: now, tag: "v1", commit, attemptedAt: now, failure: null });
  return {
    repos: { [PROGRESS_REPO]: copy("progress-1"), [SKILLS_REPO]: copy("skills-1") },
    access: Object.fromEntries(ALL_REPOS.map((repo) => [repo, { permission: "write", checkedAt: now }])),
  };
}

// A laptop and target on which every check passes.
export function ready(now: number = Date.now()) {
  const fs = new FakeLaptop();
  for (const name of SKILLS) {
    const path = `${paths.skillsCopy}/skills/engineering/${name}`;
    fs.dirs.add(path);
    fs.links.set(`/home/f/.claude/skills/${name}`, path);
  }
  fs.files.set(paths.syncRecord, JSON.stringify(syncedRecord(now)));
  fs.files.set(`${paths.targetDir}/untracked/.env.test`, "X=1");
  const probes = new FakeProbes();
  const target = new FakeTarget();
  target.labels = [...LABELS];
  target.files = {
    "CLAUDE.md": "## Agent skills\n",
    "docs/agents/issue-tracker.md": "x",
    "docs/agents/triage.md": TRIAGE,
    "docs/agents/domain.md": "x",
    "docs/agents/commands.md": COMMANDS,
  };
  return { fs, probes, target };
}
