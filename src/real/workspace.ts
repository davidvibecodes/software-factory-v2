// One issue's working copy: a git worktree of the factory's own clone.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { INSTRUCTION_FILES, LOCKED_PATHS, restoreSkillsSection } from "../locked-content.js";
import { writeLog } from "../logs.js";
import { parseCommands, type Commands } from "../target-contract.js";
import type { CheckResult, WorkspacePort } from "../workspace.js";
import { exec, git } from "./exec.js";

export interface TargetDirs {
  root: string; // ~/.software-factory/<owner>/<repo>
  clone: string;
  logs: string;
  untracked: string;
}

export const issueTextPath = (dirs: TargetDirs, n: number): string => join(dirs.root, "issues", `issue-${n}.md`);
export const checkLogPath = (dirs: TargetDirs, n: number): string => join(dirs.logs, `issue-${n}`, "check.log");

export async function defaultBranch(clone: string): Promise<string> {
  return (await git(clone, "symbolic-ref", "--short", "refs/remotes/origin/HEAD")).replace(/^origin\//, "");
}

// Only the default branch is fetched: the tracking ref of a factory branch must keep our last push,
// because it is what the push lease compares with.
export async function fetchDefault(clone: string): Promise<string> {
  const name = await defaultBranch(clone);
  await git(clone, "fetch", "--no-tags", "origin", `+refs/heads/${name}:refs/remotes/origin/${name}`);
  return `origin/${name}`;
}

export const show = async (cwd: string, rev: string, path: string): Promise<string | null> => {
  const result = await exec("git", ["show", `${rev}:${path}`], { cwd });
  return result.code === 0 ? result.stdout : null;
};

export async function commandsFromDefault(clone: string, base: string): Promise<Commands> {
  const commands = parseCommands((await show(clone, base, "docs/agents/commands.md")) ?? "");
  if (typeof commands === "string") throw new Error(commands);
  return commands;
}

export function copyUntracked(dirs: TargetDirs, to: string, files: string[]): void {
  for (const file of files) {
    mkdirSync(dirname(join(to, file)), { recursive: true });
    copyFileSync(join(dirs.untracked, file), join(to, file));
  }
}

export async function shell(
  command: string,
  cwd: string,
  tag: string,
  log: (text: string) => void,
): Promise<CheckResult> {
  const result = await exec("bash", ["-eo", "pipefail", "-c", command], {
    cwd,
    env: { ...process.env, FACTORY_RUN_TAG: tag },
  });
  log(`$ ${command}\n${result.stdout}${result.stderr}\nexit ${result.code}\n`);
  return result.code === 0 ? "green" : "red";
}

export function realWorkspace(dirs: TargetDirs, tag: string, issueNumber: number): WorkspacePort {
  const path = join(dirs.root, "work", `issue-${issueNumber}`);
  const log = (name: string) => (text: string) => void writeLog(dirs.logs, issueNumber, name, text);
  const base = async () => `origin/${await defaultBranch(dirs.clone)}`;
  const merging = async () => (await exec("git", ["rev-parse", "-q", "--verify", "MERGE_HEAD"], { cwd: path })).code === 0;
  const unmerged = () => git(path, "diff", "--name-only", "--diff-filter=U");
  let checkOutput = "";

  const remove = async (): Promise<void> => {
    if (!existsSync(path)) return;
    const branch = await git(path, "rev-parse", "--abbrev-ref", "HEAD").catch(() => "");
    await exec("git", ["worktree", "remove", "--force", path], { cwd: dirs.clone });
    rmSync(path, { recursive: true, force: true });
    await git(dirs.clone, "worktree", "prune");
    if (branch.startsWith("factory/")) await exec("git", ["branch", "-D", branch], { cwd: dirs.clone });
  };

  return {
    path,
    create: async (branch) => {
      await remove();
      const from = await fetchDefault(dirs.clone);
      await git(dirs.clone, "worktree", "prune");
      await git(dirs.clone, "worktree", "add", "--no-track", "-B", branch, path, from);
      const commands = await commandsFromDefault(dirs.clone, from);
      copyUntracked(dirs, path, commands.untracked);
      return shell(commands.setup, path, tag, log("setup.log"));
    },
    attach: async (branch) => {
      await remove();
      const from = await fetchDefault(dirs.clone);
      await git(dirs.clone, "fetch", "--no-tags", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`);
      await git(dirs.clone, "worktree", "prune");
      await git(dirs.clone, "worktree", "add", "--no-track", "-B", branch, path, `origin/${branch}`);
      const commands = await commandsFromDefault(dirs.clone, from);
      copyUntracked(dirs, path, commands.untracked);
      return shell(commands.setup, path, tag, log("setup.log"));
    },
    exists: async () => existsSync(path),
    writeIssueText: async (text) => {
      const file = issueTextPath(dirs, issueNumber);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    },
    mergeDefaultBranch: async () => {
      const from = await fetchDefault(dirs.clone);
      const baseSha = await git(path, "rev-parse", from);
      if (await merging()) return { baseSha, conflicts: true };
      const result = await exec("git", ["merge", "--no-edit", from], { cwd: path });
      if (result.code === 0) return { baseSha, conflicts: false };
      if (await unmerged()) return { baseSha, conflicts: true };
      throw new Error(`git merge failed: ${result.stderr.trim()}`);
    },
    hasConflicts: async () => (await merging()) || (await unmerged()) !== "",
    restoreLocked: async () => {
      const from = await base();
      const since = await git(path, "merge-base", from, "HEAD");
      // What the branch or the agent changed, committed or not, since it left the default branch.
      const touched = async (...paths: string[]) => {
        const changed = await git(path, "diff", "--name-only", "--no-renames", since, "--", ...paths);
        const committed = await git(path, "diff", "--name-only", "--no-renames", since, "HEAD", "--", ...paths);
        const added = await git(path, "ls-files", "--others", "--exclude-standard", "--", ...paths);
        return [...new Set(`${committed}\n${changed}\n${added}`.split("\n").filter(Boolean))];
      };
      const dropped: string[] = [];
      for (const file of await touched(...LOCKED_PATHS)) {
        const original = await show(path, from, file);
        const onDisk = existsSync(join(path, file)) ? readFileSync(join(path, file), "utf8") : null;
        // Committed or not.
        if ((await show(path, "HEAD", file)) === original && onDisk === original) continue;
        if (original === null) await git(path, "rm", "-rf", "--ignore-unmatch", "--", file);
        else await git(path, "checkout", from, "--", file);
        if (original === null) rmSync(join(path, file), { force: true });
        dropped.push(file);
      }
      for (const file of await touched(...INSTRUCTION_FILES)) {
        const current = existsSync(join(path, file)) ? readFileSync(join(path, file), "utf8") : null;
        const original = await show(path, from, file);
        const committed = await show(path, "HEAD", file);
        const restored = restoreSkillsSection(current, original);
        // Neither the working copy nor what is committed may differ in that section.
        if (restored === null || (restored === current && restoreSkillsSection(committed, original) === committed)) continue;
        writeFileSync(join(path, file), restored);
        await git(path, "add", "--", file);
        dropped.push(`${file} (Agent skills section)`);
      }
      if (dropped.length && (await exec("git", ["diff", "--cached", "--quiet"], { cwd: path })).code !== 0) {
        await git(path, "commit", "-m", "chore: restore locked setup content");
      }
      return dropped;
    },
    hasChanges: async () => (await exec("git", ["diff", "--quiet", `${await base()}...HEAD`], { cwd: path })).code !== 0,
    changedLines: async () => {
      const stat = await git(path, "diff", "--numstat", `${await base()}...HEAD`);
      return stat.split("\n").reduce((total, line) => {
        const [added, removed] = line.split("\t");
        return total + (Number(added) || 0) + (Number(removed) || 0);
      }, 0);
    },
    lastCheckOutput: () => checkOutput,
    runCheck: async () => {
      // Only what will be pushed is checked. Leftovers are stashed, not lost; ignored files stay.
      if (await git(path, "status", "--porcelain")) {
        await git(path, "stash", "push", "--include-untracked", "-m", `factory: uncommitted before check, #${issueNumber}`);
      }
      const commands = await commandsFromDefault(dirs.clone, await base());
      return shell(commands.check, path, tag, (text) => {
        checkOutput = text;
        log("check.log")(text);
      });
    },
    runCheckOnDefaultBranch: async () => {
      const from = await fetchDefault(dirs.clone);
      return runOnCleanCopy(dirs, tag, from, await commandsFromDefault(dirs.clone, from), log("default-branch.log"));
    },
    pushWithLease: async () => {
      const branch = await git(path, "rev-parse", "--abbrev-ref", "HEAD");
      const known = await exec("git", ["rev-parse", "-q", "--verify", `refs/remotes/origin/${branch}`], { cwd: path });
      const result = await exec(
        "git",
        ["push", `--force-with-lease=${branch}:${known.stdout.trim()}`, "origin", `HEAD:refs/heads/${branch}`],
        { cwd: path },
      );
      if (result.code === 0) return git(path, "rev-parse", "HEAD");
      if (/rejected|stale info/.test(result.stderr)) return null;
      throw new Error(`git push failed: ${result.stderr.trim()}`);
    },
    remove,
  };
}

// Setup and check on an untouched copy of the default branch, removed afterwards.
export async function runOnCleanCopy(
  dirs: TargetDirs,
  tag: string,
  from: string,
  commands: { setup: string; check: string; untracked?: string[] },
  log: (text: string) => void,
): Promise<CheckResult> {
  const path = join(dirs.root, "work", "default-branch");
  const drop = async () => {
    await exec("git", ["worktree", "remove", "--force", path], { cwd: dirs.clone });
    rmSync(path, { recursive: true, force: true });
    await git(dirs.clone, "worktree", "prune");
  };
  await drop();
  await git(dirs.clone, "worktree", "add", "--detach", path, from);
  try {
    copyUntracked(dirs, path, commands.untracked ?? []);
    if ((await shell(commands.setup, path, tag, log)) === "red") return "red";
    return await shell(commands.check, path, tag, log);
  } finally {
    await drop();
  }
}
