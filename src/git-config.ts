import { chmodSync, writeFileSync } from "node:fs";

// Writes made by git and Sandcastle go to this file, never to the founder's global config.
export function writeFactoryGitConfig(path: string, founderConfigs: string[]): { GIT_CONFIG_GLOBAL: string } {
  const quote = (value: string) => `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
  writeFileSync(path, founderConfigs.map((p) => `[include]\n\tpath = ${quote(p)}\n`).join(""), { mode: 0o600 });
  chmodSync(path, 0o600);
  return { GIT_CONFIG_GLOBAL: path };
}
