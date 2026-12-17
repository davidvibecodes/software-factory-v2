// Wires the real adapters for the command line.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import type { CliTarget, CliWorld, Laptop, Settings } from "../cli.js";
import { stateLedger } from "../interruptions.js";
import { makeCopies } from "../repo-sync.js";
import { writeFactoryGitConfig } from "../git-config.js";
import { withLabelNames } from "../label-names.js";
import { deleteOldLogs, restrictPermissions, writeLog } from "../logs.js";
import type { Paths } from "../probes.js";
import { makeRedactor, secretValues } from "../redact.js";
import { installSignalHandlers } from "../signals.js";
import { labelNames } from "../target-contract.js";
import { realAgent } from "./agent.js";
import { exec } from "./exec.js";
import { realGitHub } from "./github.js";
import { fileState, realClock, realFs, realHost, realProbes } from "./laptop.js";
import { realRepoPort } from "./repo-sync.js";
import { realStateRepo } from "./state-repo.js";
import { realTargetProbes } from "./target.js";
import { realWorkspace, show, type TargetDirs } from "./workspace.js";

const factoryRepo = fileURLToPath(new URL("../..", import.meta.url)).replace(/\/$/, "");
const home = homedir();
const factoryHome = join(home, ".software-factory");
const STOP_FILE = "stop-requested";

// Where the laptop keeps the copies of the factory's repositories, and the record of when each was synced.
function pathsFor(targetDir: string): Paths {
  return {
    home,
    factoryRepo,
    targetDir,
    progressCopy: join(factoryHome, "progress"),
    skillsCopy: join(factoryHome, "skills"),
    stateCopy: join(factoryHome, "state"),
    syncRecord: join(factoryHome, "sync.json"),
  };
}

function laptopParts(paths: Paths): Pick<Laptop, "copies" | "stateRepo"> {
  return {
    copies: makeCopies(realRepoPort(), realFs, paths, realClock),
    stateRepo: realStateRepo(paths.stateCopy),
  };
}

const readText = (path: string): string => (existsSync(path) ? readFileSync(path, "utf8") : "");

function machineEnv(): Record<string, string> {
  const lines = readText(join(factoryHome, ".env")).split("\n");
  return Object.fromEntries(lines.map((l) => l.match(/^(FACTORY_\w+)=(.+)$/)?.slice(1)).filter((m) => !!m) as [string, string][]);
}

function readUntracked(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? readUntracked(join(dir, e.name)) : [readText(join(dir, e.name))],
  );
}

const touch = (path: string): void => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, "");
};
const touchedSince = (path: string, time: number): boolean => existsSync(path) && statSync(path).mtimeMs >= time;

async function openTarget(env: Record<string, string | undefined>, path: string | undefined): Promise<CliTarget | null> {
  // The path only identifies the remote; the founder's checkout is never touched.
  const remote = await exec("git", ["remote", "get-url", "origin"], { cwd: resolve(path ?? ".") });
  const repo = remote.stdout.trim().match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/)?.[1];
  if (remote.code !== 0 || !repo) return null;

  const root = join(factoryHome, ...repo.split("/"));
  const dirs: TargetDirs = { root, clone: join(root, "clone"), logs: join(root, "logs"), untracked: join(root, "untracked") };
  const paths = pathsFor(root);
  const settings: Settings = JSON.parse(readText(join(root, "settings.json")) || "{}");
  const target = realTargetProbes(repo, dirs, repo);
  // Refreshing is left to preflight, so that stop and status do not disturb a running session.
  if (!existsSync(join(dirs.clone, ".git"))) await target.ensureClone();

  const triage = (await show(dirs.clone, "origin/HEAD", "docs/agents/triage.md")) ?? "";
  const gh = withLabelNames(realGitHub(repo, dirs.clone), labelNames(triage));
  const iterations = Number(settings.iterations ?? env.FACTORY_ITERATIONS) || 1;

  return {
    fs: realFs,
    probes: realProbes(factoryRepo),
    name: repo,
    paths,
    ...laptopParts(paths),
    target,
    settings,
    requestStop: async () => touch(join(root, STOP_FILE)),
    stopRequestedSince: async (time) =>
      touchedSince(join(root, STOP_FILE), time) || touchedSince(join(factoryHome, STOP_FILE), time),
    deps: {
      gh,
      clock: realClock,
      state: fileState(join(root, "state.json")),
      ledger: stateLedger(realStateRepo(paths.stateCopy), repo),
      host: realHost(repo, dirs.clone),
      agent: realAgent(dirs, repo, { runMinutes: settings.runMinutes ?? 60, iterations, lean: settings.lean === true }),
      workspaceFor: (n) => realWorkspace(dirs, repo, n),
      redact: makeRedactor(secretValues(process.env, readUntracked(dirs.untracked))),
      ciWaitMs: (settings.ciWaitMinutes ?? 30) * 60_000,
      reviewLines: Number.isInteger(settings.reviewLines) && settings.reviewLines! > 0 ? settings.reviewLines : undefined,
      logs: {
        deleteOld: async () => deleteOldLogs(dirs.logs, Date.now(), settings.logDays),
        raw: async (n, kind, lines) => void writeLog(dirs.logs, n, `${kind}.raw.jsonl`, `${lines.join("\n")}\n`),
      },
      saveReport: async (text) => {
        mkdirSync(join(root, "reports"), { recursive: true });
        writeFileSync(join(root, "reports", `${new Date().toISOString().replaceAll(":", "-")}.txt`), text);
      },
    },
  };
}

export function realWorld(): CliWorld {
  restrictPermissions();
  mkdirSync(factoryHome, { recursive: true });
  const factoryConfig = join(factoryHome, "gitconfig");
  // A child of the runner already points at the factory's file; the founder's is then the usual one.
  const inherited = process.env.GIT_CONFIG_GLOBAL;
  const own = inherited && inherited !== factoryConfig ? inherited : join(home, ".gitconfig");
  Object.assign(process.env, writeFactoryGitConfig(factoryConfig, [join(home, ".config", "git", "config"), own]));
  const env = { ...machineEnv(), ...process.env };

  return {
    env,
    laptop: hostname(),
    newSessionId: () => `${hostname()}-${process.pid}-${Date.now()}`,
    print: (line) => console.log(line),
    ask: async (question) => {
      const terminal = createInterface({ input: process.stdin, output: process.stdout });
      try {
        return await terminal.question(question);
      } finally {
        terminal.close();
      }
    },
    openTarget: (path) => openTarget(env, path),
    openLaptop: async () => {
      const paths = pathsFor(factoryHome);
      return { fs: realFs, probes: realProbes(factoryRepo), paths, ...laptopParts(paths) };
    },
    stopEverySession: async () => touch(join(factoryHome, STOP_FILE)),
    onSignals: (path) =>
      installSignalHandlers(
        process,
        () =>
          // In a session of its own: a closing terminal can signal the group again and kill the release.
          void execFileSync(
            "setsid",
            ["--wait", join(factoryRepo, "bin", "factory"), "release-on-signal", path ?? ".", String(process.pid)],
            { stdio: "ignore", timeout: 60_000 },
          ),
        (code) => process.exit(code),
      ),
  };
}
