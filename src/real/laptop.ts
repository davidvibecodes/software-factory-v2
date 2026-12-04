// The laptop's processes, saved state, files and probes.
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { lstat, mkdir, readdir, readFile, readlink, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Clock } from "../clock.js";
import type { Host } from "../host.js";
import { stopTagged, type ProcessList } from "../processes.js";
import type { LaptopFs, Probes, Tool } from "../probes.js";
import { readRunOutput } from "../run-output.js";
import type { State, StateStore } from "../state.js";
import { exec } from "./exec.js";

export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  every: (ms, fn) => {
    const timer = setInterval(() => void fn(), ms);
    return () => clearInterval(timer);
  },
};

export const processes: ProcessList = {
  list: async () =>
    readdirSync("/proc")
      .filter((name) => /^\d+$/.test(name) && Number(name) !== process.pid)
      .map((name) => {
        try {
          const tag = readFileSync(`/proc/${name}/environ`, "utf8")
            .split("\0")
            .find((v) => v.startsWith("FACTORY_RUN_TAG="))
            ?.slice("FACTORY_RUN_TAG=".length);
          return { pid: Number(name), tag };
        } catch {
          return { pid: Number(name) }; // another user's, or already gone
        }
      }),
  kill: async (pid, signal) => void process.kill(pid, signal),
};

function removeLocks(dir: string): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) removeLocks(path);
    else if (entry.name.endsWith(".lock")) rmSync(path, { force: true });
  }
}

export function realHost(tag: string, clone: string): Host {
  return {
    pid: process.pid,
    bootId: async () => readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim(),
    isAlive: async (pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    },
    stopTaggedProcesses: () => stopTagged(processes, tag, realClock),
    removeStaleGitLocks: async () => removeLocks(join(clone, ".git")),
  };
}

export function fileState(path: string): StateStore {
  return {
    read: async (): Promise<State> =>
      existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as State) : { issues: {} },
    write: async (state) => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(`${path}.new`, JSON.stringify(state, null, 2), { mode: 0o600 });
      chmodSync(`${path}.new`, 0o600);
      renameSync(`${path}.new`, path);
    },
  };
}

export const realFs: LaptopFs = {
  readFile: (path) => readFile(path, "utf8").catch(() => null),
  writeFile: (path, text) => writeFile(path, text),
  exists: (path) => lstat(path).then(() => true, () => false),
  readLink: (path) => readlink(path).catch(() => null),
  list: (dir) => readdir(dir).catch(() => []),
  mkdirp: async (dir) => void (await mkdir(dir, { recursive: true })),
  symlink: (target, path) => symlink(target, path),
};

const output = async (command: string, args: string[], cwd?: string): Promise<string | null> => {
  const result = await exec(command, args, { cwd });
  return result.code === 0 ? result.stdout.trim() : null;
};

export function realProbes(factoryRepo: string): Probes {
  return {
    env: process.env,
    isWsl: async () => /microsoft/i.test(readFileSync("/proc/version", "utf8")),
    isRoot: async () => process.getuid?.() === 0,
    toolVersion: async (tool: Tool) => (await output(tool, ["--version"]))?.match(/\d+\.\d+\.\d+/)?.[0] ?? null,
    gitConfig: (key) => output("git", ["config", "--global", "--includes", key]),
    ghLogin: () => output("gh", ["api", "user", "-q", ".login"]),
    claudeSignedIn: async () => {
      try {
        return JSON.parse((await output("claude", ["auth", "status"])) ?? "{}").loggedIn === true;
      } catch {
        return false;
      }
    },
    factoryRepo: async () => {
      const fetched = await exec("git", ["fetch", "--quiet"], { cwd: factoryRepo });
      const behind = await output("git", ["rev-list", "--count", "HEAD..@{upstream}"], factoryRepo);
      const status = await output("git", ["status", "--porcelain"], factoryRepo);
      // Anything that cannot be confirmed counts against the session.
      return { behind: fetched.code !== 0 || behind !== "0", dirty: status !== "" };
    },
    plugins: async () => JSON.parse((await output("claude", ["plugin", "list", "--json"])) ?? "[]"),
    weeklyUse: async () => {
      const result = await exec("claude", [
        "-p", "Reply with: ok", "--model", "claude-haiku-5-5", "--output-format", "stream-json", "--verbose",
      ]);
      return readRunOutput(result.stdout.split("\n")).weeklyUse;
    },
  };
}
