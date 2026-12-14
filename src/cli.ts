import { parseArgs } from "node:util";
import { guardIsLive } from "./guard.js";
import { interrupt } from "./interrupt.js";
import { MERGE_LOCK_REF } from "./merge-lock.js";
import { onboard } from "./onboard.js";
import { preflight, type PreflightResult } from "./preflight.js";
import type { LaptopFs, Paths, Probes, TargetProbes } from "./probes.js";
import { describeClaim, releaseClaim, type HeldClaim } from "./release.js";
import { runSession, type SessionDeps } from "./session.js";
import { markerRef, MarkerPublisher } from "./marker.js";
import { FACTORY_VERSION, type SyncCopies } from "./repo-sync.js";
import type { StateRepo } from "./state-repo.js";

export interface Settings {
  maxIssues?: number;
  iterations?: number;
  runMinutes?: number;
  ciWaitMinutes?: number;
  logDays?: number;
  watchMinutes?: number; // the monitor cycle, ten minutes by default
  reviewLines?: number; // changed lines above which a review run follows the implement run, 400 by default
  lean?: boolean; // the lean run profile: Claude starts without MCP servers. Off until a measured run decides it
}

export interface Laptop {
  fs: LaptopFs;
  probes: Probes;
  paths: Paths;
  copies?: SyncCopies; // the laptop's copies of the progress, skills and state repositories
  stateRepo?: StateRepo; // the state repository, through its clone on this laptop
}

export interface CliTarget extends Laptop {
  name: string; // owner/repo
  deps: SessionDeps;
  target: TargetProbes;
  settings: Settings; // the project's settings file
  requestStop(): Promise<void>;
  stopRequestedSince(time: number): Promise<boolean>;
}

export interface CliWorld {
  env: Record<string, string | undefined>; // the environment over the machine-level file
  laptop: string;
  newSessionId(): string;
  print(line: string): void;
  ask(question: string): Promise<string>;
  // The path only identifies the GitHub remote; without one, the current folder. Null outside a repo.
  openTarget(path: string | undefined): Promise<CliTarget | null>;
  openLaptop(): Promise<Laptop>;
  stopEverySession(): Promise<void>;
  onSignals(path: string | undefined): void;
}

const USAGE = `Usage:
  factory onboard [repo-path]
  factory preflight [repo-path]
  factory run <repo-path> [--max-issues N] [--watch] [--weekly-limit PCT]
  factory monitor <repo-path> [--max-issues N] [--weekly-limit PCT]
  factory stop [repo-path]
  factory release <issue> [repo-path] [--yes] [--handover]
  factory status [repo-path]`;

export async function runCli(argv: string[], world: CliWorld): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        "max-issues": { type: "string" },
        "weekly-limit": { type: "string" },
        watch: { type: "boolean" },
        yes: { type: "boolean" },
        handover: { type: "boolean" },
      },
    });
  } catch (error) {
    world.print(`${(error as Error).message}\n${USAGE}`);
    return 2;
  }
  const { values, positionals } = parsed;
  const [command, first, second] = positionals;
  const usage = (): number => (world.print(USAGE), 2);
  const needTarget = async (path: string | undefined): Promise<CliTarget | null> => {
    const target = await world.openTarget(path);
    if (!target) world.print("not a repository with a GitHub remote");
    return target;
  };
  // Preflight and onboarding rewrite the factory's clone, so they wait for a running session to end.
  const isBusy = async ({ deps }: CliTarget): Promise<boolean> => {
    const busy = await guardIsLive((await deps.state.read()).guard, deps.host);
    if (busy) world.print("a session is already running for this target");
    return busy;
  };
  const printPreflight = ({ failures, warnings }: PreflightResult): void => {
    for (const warning of warnings) world.print(`warning: ${warning}`);
    for (const f of failures) world.print(`FAIL: ${f.problem}\n  fix: ${f.fix}`);
    if (!failures.length) world.print("preflight passed");
  };

  switch (command) {
    case "onboard":
    case "preflight": {
      const target = first ? await needTarget(first) : null;
      if (first && !target) return 1;
      if (target && (await isBusy(target))) return 1;
      const { fs, probes, paths, copies } = target ?? (await world.openLaptop());
      if (command === "onboard") {
        await onboard(fs, probes, paths, world, target?.target, copies ? () => copies.sync() : undefined);
        return 0;
      }
      const result = await preflight(fs, probes, paths, target?.target);
      printPreflight(result);
      return result.failures.length ? 1 : 0;
    }

    // `monitor` is `run --watch`: it stays up with an empty queue and checks again on every cycle.
    case "run":
    case "monitor": {
      if (!first) return usage();
      const flag = values["max-issues"];
      if (flag !== undefined && !/^\d+$/.test(flag)) return usage();
      // The flag, then the machine's file, then 85%: the share of the weekly window at which claiming stops.
      const percent = values["weekly-limit"] ?? world.env.FACTORY_WEEKLY_LIMIT ?? "85";
      if (!/^\d+$/.test(percent) || Number(percent) < 1 || Number(percent) > 100) return usage();
      if (Number(percent) < 50 || Number(percent) > 95) {
        world.print(`warning: a weekly limit of ${percent}% is outside the usual 50% to 95%`);
      }
      // Before anything can create a sandbox.
      world.onSignals(first);
      const target = await needTarget(first);
      if (!target) return 1;
      if (await isBusy(target)) return 1;
      const { fs, probes, paths, deps, settings } = target;
      const checked = await preflight(fs, probes, paths, target.target);
      printPreflight(checked);
      if (checked.failures.length) return 1;
      if (checked.weeklyUse === undefined) world.print("the weekly usage figure is not available; claiming anyway");
      else world.print(`weekly usage window: ${Math.round(checked.weeklyUse * 100)}% used`);

      const limit = flag ?? settings.maxIssues ?? world.env.FACTORY_MAX_ISSUES;
      const started = deps.clock.now();
      const founder = (await probes.ghLogin())!;
      await runSession(
        {
          ...deps,
          print: world.print,
          copies: target.copies,
          presence: target.stateRepo
            ? {
                publisher: new MarkerPublisher(target.stateRepo, markerRef(target.name, founder)),
                target: target.name,
                factoryVersion: FACTORY_VERSION,
              }
            : undefined,
        },
        {
          founder,
          laptop: world.laptop,
          sessionId: world.newSessionId(),
          maxIssues: limit === undefined || limit === "" ? undefined : Number(limit),
          weeklyUse: checked.weeklyUse,
          weeklyLimit: Number(percent) / 100,
          stopRequested: () => target.stopRequestedSince(started),
          watch: command === "monitor" || values.watch === true,
          cycleMs: (settings.watchMinutes ?? 10) * 60_000,
        },
      );
      return 0;
    }

    case "stop": {
      const target = await world.openTarget(first);
      if (target) await target.requestStop();
      else await world.stopEverySession();
      world.print(`${target ? "the session" : "every session"} will stop after the issue in hand`);
      return 0;
    }

    case "release": {
      if (!first || !/^#?\d+$/.test(first)) return usage();
      const issueNumber = Number(first.replace("#", ""));
      const target = await needTarget(second);
      if (!target) return 1;
      const show = (c: HeldClaim | null): void =>
        c === null
          ? world.print(`#${issueNumber} is not claimed; this laptop's saved work is what would be handed over`)
          : world.print(
          [
            `#${issueNumber} is claimed by ${c.founder} on ${c.laptop} since ${new Date(c.since).toISOString()}`,
            `labels: ${c.labels.join(", ") || "none"}`,
            `pull request: ${c.pr === null ? "none" : `#${c.pr}`}`,
          ].join("\n"),
        );
      const handover = values.handover === true;
      const result = await releaseClaim(target.deps, { issueNumber, handover }, async (claim) => {
        show(claim);
        const question = handover ? "Hand it over? Type yes: " : "Release it? Type yes: ";
        return values.yes || (await world.ask(question)).trim() === "yes";
      });
      world.print(`#${issueNumber}: ${result}`);
      return result === "released" || result === "handed-over" ? 0 : 1;
    }

    case "status": {
      const target = await needTarget(first);
      if (!target) return 1;
      const { gh, state } = target.deps;
      const list = (numbers: number[]) => numbers.map((n) => `#${n}`).join(", ") || "none";
      const queue = (await gh.listIssues())
        .filter((i) => i.state === "open" && i.labels.includes("ready-for-agent"))
        .map((i) => i.number)
        .sort((a, b) => a - b);
      world.print(`Queue: ${list(queue)}`);
      const waiting = (await gh.listIssues())
        .filter((i) => i.state === "open" && i.labels.includes("awaiting-review"))
        .map((i) => i.number)
        .sort((a, b) => a - b);
      world.print(`Awaiting review: ${list(waiting)}`);
      world.print("Claims:");
      const claims = (await gh.listRefs("refs/factory/claims/")).map((r) => Number(r.split("/").at(-1)));
      for (const n of claims.sort((a, b) => a - b)) {
        const c = await describeClaim(gh, n);
        if (c) world.print(`  #${n}: ${c.founder} on ${c.laptop} since ${new Date(c.since).toISOString()}`);
      }
      if (!claims.length) world.print("  none");
      const lock = await gh.readRef(MERGE_LOCK_REF);
      const holder = lock === null ? null : await gh.readLockCommit(lock);
      world.print(
        `Merge lock: ${holder ? `${holder.holder} until ${new Date(holder.expiresAt).toISOString()}` : "free"}`,
      );
      const saved = Object.entries((await state.read()).issues).filter(([, r]) => r.progress?.started);
      world.print(`Saved work: ${list(saved.map(([n]) => Number(n)))}`);
      return 0;
    }

    // Run by the signal handler, which waits for it, so that a release finishes before the exit.
    case "release-on-signal": {
      const target = await needTarget(first);
      if (!target) return 1;
      const { deps } = target;
      // Only the session that holds the guard may release; `second` is the signalled process.
      if (second !== undefined && (await deps.state.read()).guard?.pid !== Number(second)) return 0;
      await deps.host.stopTaggedProcesses();
      for (const [n, record] of Object.entries((await deps.state.read()).issues)) {
        if (record.claimSha) await interrupt(deps, Number(n), "founder-stop");
      }
      const local = await deps.state.read();
      delete local.guard;
      await deps.state.write(local);
      return 0;
    }

    default:
      return usage();
  }
}
