import type { LaptopFs, Paths } from "./probes.js";

export const settingsPath = (paths: Paths): string => `${paths.home}/.claude/settings.json`;

// The founder's user settings; null when the file is there but cannot be parsed.
export async function readSettings(fs: LaptopFs, paths: Paths): Promise<Record<string, any> | null> {
  const text = await fs.readFile(settingsPath(paths));
  if (text === null) return {};
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

// Built-in plugins ship with Claude Code; every other enabled plugin counts as another skill plugin.
export const isOtherPlugin = (plugin: { id: string; enabled: boolean }): boolean =>
  plugin.enabled && !plugin.id.endsWith("@builtin");

export interface SkillLink {
  name: string; // the name the skill is linked under in ~/.claude/skills
  path: string; // where the synced copy keeps it
}

// The skills repository keeps each skill at skills/<category>/<name>. Each is linked under its name alone.
export async function skillLinks(fs: LaptopFs, paths: Paths): Promise<SkillLink[]> {
  const root = `${paths.skillsCopy}/skills`;
  const links: SkillLink[] = [];
  for (const category of await fs.list(root)) {
    for (const name of await fs.list(`${root}/${category}`)) {
      links.push({ name, path: `${root}/${category}/${name}` });
    }
  }
  return links.sort((a, b) => a.name.localeCompare(b.name));
}
