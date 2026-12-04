import { FakeLaptop, FakeProbes, FakeTarget } from "../src/fake-probes.js";
import type { Paths } from "../src/probes.js";

export const paths: Paths = { home: "/home/f", factoryRepo: "/factory", targetDir: "/home/f/.software-factory/o/r" };
export const SKILLS = ["implement", "tdd"];

export const COMMANDS = "## Setup\n\n```bash\nnpm ci\n```\n\n## Check\n\n```bash\nnpm test\n```\n\n## Untracked files\n\n- `.env.test`\n";
export const TRIAGE = ["needs-triage", "needs-info", "ready-for-agent", "ready-for-human", "wontfix"]
  .map((l) => `| \`${l}\` | \`${l}\` | x |`)
  .join("\n");
export const LABELS = ["needs-triage", "needs-info", "ready-for-agent", "ready-for-human", "wontfix", "agent:implement", "agent:review", "agent:blocked"];

// A laptop and target on which every check passes.
export function ready() {
  const fs = new FakeLaptop();
  for (const name of SKILLS) {
    fs.dirs.add(`/factory/skills/${name}`);
    fs.links.set(`/home/f/.claude/skills/${name}`, `/factory/skills/${name}`);
  }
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
