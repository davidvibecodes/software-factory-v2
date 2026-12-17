// The copies the monitor keeps on the laptop (spec: Local copies, ADR 0015). The progress repository follows its
// `stable` tag. The skills repository follows the tag named in the progress repository's skills.pin. The state
// repository is cloned. Access to all four repositories is checked during each sync, and preflight reads the result
// instead of asking GitHub on every run.
import type { Clock } from "./clock.js";
import { MARKER_CYCLE_MS } from "./marker.js";
import type { LaptopFs, Paths } from "./probes.js";

export const PROGRESS_REPO = "davidvibecodes/software-factory-v2";
export const DESIGN_REPO = "davidvibecodes/software-factory-design-v2";
export const SKILLS_REPO = "theultimatebaka/software-factory-skills";
export const STATE_REPO = "theultimatebaka/software-factory-state";
export const ALL_REPOS = [PROGRESS_REPO, DESIGN_REPO, SKILLS_REPO, STATE_REPO];
export const PROGRESS_TAG = "stable";
export const SKILLS_PIN = "skills.pin";
export const FACTORY_VERSION = "0.1.0";
// The permissions that let a founder push a change and move a tag.
export const WRITE_PERMISSIONS = ["admin", "maintain", "write"];
// A copy last synced longer ago than this many monitor cycles is reported by preflight.
const STALE_CYCLES = 3;

export interface RepoRecord {
  syncedAt: number | null; // the last successful sync
  tag: string | null;
  commit: string | null;
  attemptedAt: number | null;
  failure: string | null; // the last attempt's failure; the copy is still the last good one
}

export interface SyncRecord {
  repos: Record<string, RepoRecord>;
  access: Record<string, { permission: string; checkedAt: number }>;
}

// The git and GitHub calls a sync makes. The real one uses git and the founder's gh login; tests use FakeRepoPort.
export interface RepoPort {
  // Clones the repository into dir when it is missing, then fetches its tags.
  fetch(repo: string, dir: string): Promise<void>;
  commitOfTag(dir: string, tag: string): Promise<string | null>;
  // A file as it stands in the copy, or null when it is not there.
  readFile(dir: string, path: string): Promise<string | null>;
  isDirty(dir: string): Promise<boolean>;
  checkout(dir: string, commit: string): Promise<void>;
  permission(repo: string): Promise<string>; // "none" when the founder cannot see the repository
}

export interface SyncCopies {
  sync(): Promise<string[]>; // syncs now; returns the lines to show
  syncIfDue(): Promise<string[]>; // syncs at most once per monitor cycle; empty when not due
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const emptyRepo = (): RepoRecord => ({ syncedAt: null, tag: null, commit: null, attemptedAt: null, failure: null });

export async function readSyncRecord(fs: LaptopFs, paths: Paths): Promise<SyncRecord | null> {
  const text = await fs.readFile(paths.syncRecord);
  if (text === null) return null;
  try {
    return JSON.parse(text) as SyncRecord;
  } catch {
    return null;
  }
}

function markFailed(record: SyncRecord, repo: string, now: number, failure: string): void {
  record.repos[repo] = { ...(record.repos[repo] ?? emptyRepo()), attemptedAt: now, failure };
}

// Moves a copy to a tag. Any failure leaves the copy where it was and records why.
async function follow(
  port: RepoPort,
  record: SyncRecord,
  repo: string,
  dir: string,
  tag: string,
  now: number,
): Promise<void> {
  try {
    await port.fetch(repo, dir);
    if (await port.isDirty(dir)) throw new Error("the copy has local changes");
    const commit = await port.commitOfTag(dir, tag);
    if (commit === null) throw new Error(`the tag ${tag} does not exist`);
    await port.checkout(dir, commit);
    record.repos[repo] = { syncedAt: now, tag, commit, attemptedAt: now, failure: null };
  } catch (error) {
    markFailed(record, repo, now, messageOf(error));
  }
}

async function cloneOnly(port: RepoPort, record: SyncRecord, repo: string, dir: string, now: number): Promise<void> {
  try {
    await port.fetch(repo, dir);
    record.repos[repo] = { ...(record.repos[repo] ?? emptyRepo()), syncedAt: now, attemptedAt: now, failure: null };
  } catch (error) {
    markFailed(record, repo, now, messageOf(error));
  }
}

// One sync. Returns a line for each copy whose last attempt failed. Only the copies are changed, never a running session.
export async function syncCopies(port: RepoPort, fs: LaptopFs, paths: Paths, now: number): Promise<string[]> {
  await fs.mkdirp(`${paths.home}/.software-factory`);
  const record: SyncRecord = (await readSyncRecord(fs, paths)) ?? { repos: {}, access: {} };

  await follow(port, record, PROGRESS_REPO, paths.progressCopy, PROGRESS_TAG, now);
  // The pin is read from the progress copy as it now stands, so a failed progress sync keeps the old pin.
  const pin = (await port.readFile(paths.progressCopy, SKILLS_PIN))?.trim();
  if (pin) await follow(port, record, SKILLS_REPO, paths.skillsCopy, pin, now);
  else markFailed(record, SKILLS_REPO, now, `${SKILLS_PIN} is missing from the progress copy`);
  await cloneOnly(port, record, STATE_REPO, paths.stateCopy, now);

  for (const repo of ALL_REPOS) {
    try {
      record.access[repo] = { permission: await port.permission(repo), checkedAt: now };
    } catch {
      // The last known answer stays until GitHub can be reached again.
    }
  }
  await fs.writeFile(paths.syncRecord, `${JSON.stringify(record, null, 2)}\n`);

  return Object.entries(record.repos)
    .filter(([, entry]) => entry.failure)
    .map(([repo, entry]) => `${repo}: ${entry.failure}; the laptop keeps its last good copy`);
}

// The monitor's view of the sync: now, or at most once per cycle. A sync that throws is reported, never raised.
export function makeCopies(port: RepoPort, fs: LaptopFs, paths: Paths, clock: Clock): SyncCopies {
  let lastAttempt: number | null = null;
  const sync = async (): Promise<string[]> => {
    lastAttempt = clock.now();
    try {
      return await syncCopies(port, fs, paths, clock.now());
    } catch (error) {
      return [`the copies were not synced: ${messageOf(error)}`];
    }
  };
  return {
    sync,
    async syncIfDue() {
      if (lastAttempt !== null && clock.now() - lastAttempt < MARKER_CYCLE_MS) return [];
      return sync();
    },
  };
}

export interface CopyReport {
  failures: { problem: string; fix: string }[]; // any one stops the session
  warnings: string[];
}

// What preflight says about the copies, from the last sync alone. It asks GitHub nothing.
export function copyReport(record: SyncRecord | null, now: number, cycleMs = MARKER_CYCLE_MS): CopyReport {
  const failures: CopyReport["failures"] = [];
  const warnings: string[] = [];
  const fix = "factory onboard, which syncs the copies";

  for (const [label, repo] of [
    ["progress", PROGRESS_REPO],
    ["skills", SKILLS_REPO],
  ] as const) {
    const entry = record?.repos[repo];
    if (!entry || entry.syncedAt === null) {
      failures.push({ problem: `the ${label} copy has never been synced`, fix });
      continue;
    }
    if (now - entry.syncedAt > STALE_CYCLES * cycleMs) {
      const minutes = Math.round((now - entry.syncedAt) / 60_000);
      warnings.push(`the ${label} copy was last synced ${minutes} minutes ago; it may be out of date`);
    }
    if (entry.failure) warnings.push(`the last sync of the ${label} copy failed: ${entry.failure}`);
  }

  for (const repo of ALL_REPOS) {
    const access = record?.access[repo];
    if (!access) {
      failures.push({ problem: `access to ${repo} has not been checked`, fix });
    } else if (!WRITE_PERMISSIONS.includes(access.permission)) {
      failures.push({ problem: `no write access to ${repo}`, fix: "ask an owner of the repository for write access" });
    }
  }
  return { failures, warnings };
}
