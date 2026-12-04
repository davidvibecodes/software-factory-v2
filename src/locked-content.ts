// The parts of a target that agents may never change.

export const LOCKED_PATHS = ["docs/agents", ".claude", ".agents", ".sandcastle"];
export const INSTRUCTION_FILES = ["CLAUDE.md", "AGENTS.md"];

const SECTION = /^## Agent skills[ \t]*\n[\s\S]*?(?=^## |(?![\s\S]))/m;

// The branch's file with its `## Agent skills` section put back to the default branch's.
// The rest of the file is memory, which agents may change.
export function restoreSkillsSection(branch: string | null, base: string | null): string | null {
  const original = base?.match(SECTION)?.[0];
  if (original === undefined) return branch?.replace(SECTION, "") ?? null;
  if (branch === null) return base;
  return SECTION.test(branch) ? branch.replace(SECTION, () => original) : `${branch.trimEnd()}\n\n${original}`;
}
