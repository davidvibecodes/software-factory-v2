import { isOtherPlugin, readSettings, skillLinks } from "./claude-settings.js";
import { MARKER_CYCLE_MS } from "./marker.js";
import type { LaptopFs, Paths, Probes, TargetProbes, Tool } from "./probes.js";
import { copyReport, readSyncRecord } from "./repo-sync.js";
import { missingDocs, parseCommands, requiredLabels } from "./target-contract.js";

const MINIMUM: Record<Tool, string> = { node: "22.22.1", claude: "2.1.336", gh: "2.46.0", git: "2.53.0" };
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
const MODEL_VARIABLES = ["ANTHROPIC_MODEL", "CLAUDE_CODE_EFFORT_LEVEL", "CLAUDE_CODE_SUBAGENT_MODEL"];

export interface PreflightResult {
  failures: { problem: string; fix: string }[]; // any one stops the session
  warnings: string[];
  weeklyUse: number | undefined;
}

const older = (version: string, minimum: string): boolean =>
  version.localeCompare(minimum, undefined, { numeric: true }) < 0;

// Checks only. It writes nothing and asks GitHub nothing about the factory's own copies: those come from the last sync.
export async function preflight(
  fs: LaptopFs,
  probes: Probes,
  paths: Paths,
  target?: TargetProbes,
  now: number = Date.now(),
): Promise<PreflightResult> {
  const failures: PreflightResult["failures"] = [];
  const warnings: string[] = [];
  const fail = (problem: string, fix: string) => void failures.push({ problem, fix });

  if (!(await probes.isWsl())) fail("not inside WSL", "run the factory from a WSL2 shell");
  if (await probes.isRoot()) fail("running as root", "run as your everyday user");
  for (const [tool, minimum] of Object.entries(MINIMUM) as [Tool, string][]) {
    const version = await probes.toolVersion(tool);
    if (!version || older(version, minimum)) {
      fail(`${tool} is ${version ?? "missing"}`, `install ${tool} ${minimum} or newer inside WSL`);
    }
  }
  for (const key of ["user.name", "user.email"]) {
    if (!(await probes.gitConfig(key))) fail(`git ${key} is unset`, `git config --global ${key} "..."`);
  }
  if (!(await probes.ghLogin())) fail("gh is not signed in", "gh auth login");
  const signedIn = await probes.claudeSignedIn();
  if (!signedIn) fail("claude is not signed in", "run `claude` and sign in with your own account");
  if (probes.env.ANTHROPIC_API_KEY !== undefined) {
    fail("ANTHROPIC_API_KEY is set", "unset ANTHROPIC_API_KEY, and remove it from your shell profile");
  }
  const repo = await probes.factoryRepo();
  if (repo.dirty) fail("the factory repo has local changes", "commit or discard them in the factory repo");

  const personal = `${paths.home}/.claude/skills`;
  const links = await skillLinks(fs, paths);
  const skills = links.map((link) => link.name);
  for (const { name, path } of links) {
    if ((await fs.readLink(`${personal}/${name}`)) !== path) {
      fail(`the skill link for ${name} is missing or points elsewhere`, `move ${personal}/${name} away if it is yours, then factory onboard`);
    }
  }
  for (const name of await fs.list(personal)) {
    if (name.startsWith(".") || name === "synced" || skills.includes(name)) continue;
    fail(`a personal skill is on: ${name}`, `move ${personal}/${name} out of ~/.claude/skills`);
  }
  const settings = await readSettings(fs, paths);
  if (!settings) fail("~/.claude/settings.json is not valid JSON", "repair the file");
  if (settings?.syncClaudeAiSkills !== false) {
    for (const bucket of await fs.list(`${personal}/synced`)) {
      if ((await fs.list(`${personal}/synced/${bucket}`)).length) {
        fail("claude.ai skills are synced to this laptop", "factory onboard, which switches them off");
        break;
      }
    }
  }
  for (const plugin of (await probes.plugins()).filter(isOtherPlugin)) {
    fail(`another plugin is on: ${plugin.id}`, "factory onboard for synced plugins, otherwise `claude plugin disable`");
  }

  for (const name of MODEL_VARIABLES) {
    if (probes.env[name]) warnings.push(`${name} is set; factory runs ignore it`);
  }
  for (const key of ["model", "effortLevel"]) {
    if (settings?.[key]) warnings.push(`your ${key} setting is ignored by factory runs`);
  }
  const cap = EFFORTS.indexOf(settings?.maxEffortLevel);
  if (cap >= 0 && cap < EFFORTS.indexOf("high")) {
    warnings.push(`your effort cap (${settings!.maxEffortLevel}) will lower factory runs`);
  }

  const copies = copyReport(await readSyncRecord(fs, paths), now, MARKER_CYCLE_MS);
  failures.push(...copies.failures);
  warnings.push(...copies.warnings);

  if (target) await checkTarget();
  return { failures, warnings, weeklyUse: signedIn ? await probes.weeklyUse() : undefined };

  async function checkTarget(): Promise<void> {
    const t = target!;
    const info = await t.info();
    if (!["admin", "maintain", "write"].includes(info.permission)) {
      fail("you have no write access to the target", "ask an owner for write access");
    }
    if (!info.issuesEnabled) fail("issues are off", "turn Issues on in the target's settings");
    if (!info.squashAllowed) fail("squash merging is not allowed", "allow squash merging in the target's settings");
    // Every merge needs an approval from someone other than the author, so the target must enforce one.
    if (!info.requiresApproval) {
      fail("the target has no approval rule", "add a branch protection rule on the default branch that requires one approving review");
    }
    await t.ensureClone();
    const read = (path: string) => t.readDefaultBranch(path);
    const missing = await missingDocs(read);
    for (const doc of missing) fail(`missing ${doc}`, "add it on the target's default branch");
    const triage = await read("docs/agents/triage.md");
    if (triage !== null) {
      for (const label of requiredLabels(triage)) {
        if (!info.labels.includes(label)) fail(`missing label ${label}`, "factory onboard <repo-path>");
      }
    }
    const text = await read("docs/agents/commands.md");
    if (text === null) return;
    const commands = parseCommands(text);
    if (typeof commands === "string") return fail(commands, "fix docs/agents/commands.md on the default branch");
    let filesReady = true;
    for (const path of commands.untracked) {
      const supplied = await fs.exists(`${paths.targetDir}/untracked/${path}`);
      if (!supplied) fail(`untracked file ${path} is not supplied`, `put it in ${paths.targetDir}/untracked/`);
      const ignored = await t.isIgnored(path);
      if (!ignored) fail(`${path} is not git-ignored in the target`, "add it to the target's .gitignore");
      filesReady &&= supplied && ignored;
    }
    if (filesReady && (await t.runOnDefaultBranch({ setup: commands.setup, check: commands.check })) === "red") {
      fail("setup or check fails on the default branch", "fix the default branch first");
    }
  }
}
