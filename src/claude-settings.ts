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

export const skillNames = async (fs: LaptopFs, paths: Paths): Promise<string[]> =>
  (await fs.list(`${paths.factoryRepo}/skills`)).filter((n) => n !== "LICENSE" && n !== "SOURCE");
