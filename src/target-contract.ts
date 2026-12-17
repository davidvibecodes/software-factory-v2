// What a target must have, read from its default branch only.

export const AGENT_DOCS = ["issue-tracker", "triage", "domain", "commands"].map((n) => `docs/agents/${n}.md`);
export const TRIAGE_ROLES = ["needs-triage", "needs-info", "ready-for-agent", "ready-for-human", "wontfix"];
export const AGENT_LABELS = ["agent:implement", "agent:review", "agent:blocked", "awaiting-review"];

export interface Commands {
  setup: string;
  check: string;
  untracked: string[];
}

const section = (text: string, heading: string): string | undefined =>
  text.match(new RegExp(`^## ${heading}[ \\t]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "m"))?.[1];

const bashBlock = (text: string | undefined): string | undefined =>
  text?.match(/^```(?:bash|sh)[ \t]*\n([\s\S]*?)^```/m)?.[1].trim() || undefined;

// Returns a description of what is wrong instead of the commands when a block is missing.
export function parseCommands(text: string): Commands | string {
  const setup = bashBlock(section(text, "Setup"));
  const check = bashBlock(section(text, "Check"));
  if (!setup || !check) return `commands.md has no bash block under ## ${setup ? "Check" : "Setup"}`;
  const untracked = (section(text, "Untracked files") ?? "")
    .split("\n")
    .map((line) => line.match(/^\s*[-*]\s+`?([^`\s]+)`?/)?.[1])
    .filter((path): path is string => !!path);
  return { setup, check, untracked };
}

// The tracker's name for each triage role, from the table in triage.md.
export function labelNames(triage: string): Record<string, string> {
  const names = Object.fromEntries(TRIAGE_ROLES.map((role) => [role, role]));
  for (const row of triage.matchAll(/^\|\s*`([^`]+)`\s*\|\s*`([^`]+)`\s*\|/gm)) {
    if (row[1] in names) names[row[1]] = row[2];
  }
  return names;
}

export const requiredLabels = (triage: string): string[] => [...Object.values(labelNames(triage)), ...AGENT_LABELS];

// The agent docs that are missing, and the `## Agent skills` section if it is.
export async function missingDocs(read: (path: string) => Promise<string | null>): Promise<string[]> {
  const missing: string[] = [];
  const instructions = [await read("CLAUDE.md"), await read("AGENTS.md")];
  if (!instructions.some((text) => text && section(text, "Agent skills") !== undefined)) {
    missing.push("an `## Agent skills` section in CLAUDE.md or AGENTS.md");
  }
  for (const path of AGENT_DOCS) if ((await read(path)) === null) missing.push(path);
  return missing;
}
