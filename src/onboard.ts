import { isOtherPlugin, readSettings, settingsPath, skillNames } from "./claude-settings.js";
import type { LaptopFs, Paths, Probes, TargetProbes } from "./probes.js";
import { missingDocs, requiredLabels } from "./target-contract.js";

export interface Terminal {
  print(line: string): void;
  ask(question: string): Promise<string>;
}

// Safe to run again. It never overwrites a founder's own files and never commits to a target.
export async function onboard(
  fs: LaptopFs,
  probes: Probes,
  paths: Paths,
  io: Terminal,
  target?: TargetProbes,
): Promise<void> {
  await linkSkills(fs, paths, io);
  await switchOffSynced(fs, probes, paths, io);

  const factoryHome = `${paths.home}/.software-factory`;
  await fs.mkdirp(factoryHome);
  const example = await fs.readFile(`${paths.factoryRepo}/.env.example`);
  if (example !== null && !(await fs.exists(`${factoryHome}/.env`))) {
    await fs.writeFile(`${factoryHome}/.env`, example);
  }

  if (!target) return;
  await fs.mkdirp(`${paths.targetDir}/untracked`);
  await fs.mkdirp(`${paths.targetDir}/logs`);
  await target.ensureClone();

  const missing = await missingDocs((path) => target.readDefaultBranch(path));
  if (missing.length) {
    io.print("The target is missing:");
    for (const doc of missing) io.print(`  - ${doc}`);
    io.print("Add them with the setup-matt-pocock-skills skill (and commands.md by hand), commit them to the");
    io.print("default branch yourself, then run factory onboard again to create the labels.");
    return;
  }
  const have = (await target.info()).labels;
  for (const label of requiredLabels((await target.readDefaultBranch("docs/agents/triage.md"))!)) {
    if (have.includes(label)) continue;
    await target.createLabel(label);
    io.print(`created label ${label}`);
  }
}

async function linkSkills(fs: LaptopFs, paths: Paths, io: Terminal): Promise<void> {
  const personal = `${paths.home}/.claude/skills`;
  await fs.mkdirp(personal);
  for (const name of await skillNames(fs, paths)) {
    const link = `${personal}/${name}`;
    const target = `${paths.factoryRepo}/skills/${name}`;
    if ((await fs.readLink(link)) === target) continue;
    if (await fs.exists(link)) io.print(`${name}: ${link} already exists and is left alone; move it away yourself`);
    else await fs.symlink(target, link);
  }
}

async function switchOffSynced(fs: LaptopFs, probes: Probes, paths: Paths, io: Terminal): Promise<void> {
  const others = (await probes.plugins()).filter(isOtherPlugin).map((p) => p.id);
  const synced = others.filter((id) => id.endsWith("@synced"));
  for (const id of others) {
    if (!synced.includes(id)) io.print(`another plugin is on: ${id}. Remove it with: claude plugin disable ${id}`);
  }
  const settings = await readSettings(fs, paths);
  if (!settings) {
    io.print(`${settingsPath(paths)} is not valid JSON, so it is left as it is. Repair it and run onboard again.`);
    return;
  }
  if (settings.syncClaudeAiPlugins === false && settings.syncClaudeAiSkills === false && !synced.length) return;
  const change = {
    syncClaudeAiPlugins: false,
    syncClaudeAiSkills: false,
    enabledPlugins: Object.fromEntries(synced.map((id) => [id, false])),
  };
  io.print(`This change to ${settingsPath(paths)} switches off synced plugins and claude.ai skills.`);
  io.print("It removes their downloaded copies and also affects Claude Desktop's WSL sessions.");
  io.print(JSON.stringify(change, null, 2));
  if ((await io.ask("Type yes to write it: ")).trim() !== "yes") return void io.print("Not written.");
  const merged = { ...settings, ...change, enabledPlugins: { ...settings.enabledPlugins, ...change.enabledPlugins } };
  await fs.writeFile(settingsPath(paths), `${JSON.stringify(merged, null, 2)}\n`);
}
