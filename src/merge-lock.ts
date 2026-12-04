import type { Clock } from "./clock.js";
import type { GitHubPort } from "./github.js";

export const MERGE_LOCK_REF = "refs/factory/merge-lock";
export const LEASE_MS = 15 * 60_000;
const POLL_MS = 30_000;
const HEARTBEAT_MS = 5 * 60_000;

export interface MergeLock {
  // Extends the lease. False once another session has taken it over.
  renew(): Promise<boolean>;
  release(): Promise<void>;
}

// Waits, with no overall limit, until the lock is free or its holder's lease has expired.
export async function acquireMergeLock(gh: GitHubPort, clock: Clock, holder: string): Promise<MergeLock> {
  const nextCommit = () => gh.createLockCommit({ holder, expiresAt: clock.now() + LEASE_MS });
  for (;;) {
    const mine = await nextCommit();
    if (await gh.createRefIfAbsent(MERGE_LOCK_REF, mine)) return held(mine);
    const current = await gh.readRef(MERGE_LOCK_REF);
    if (current === null) continue;
    if ((await gh.readLockCommit(current)).expiresAt <= clock.now()) {
      if (await gh.updateRef(MERGE_LOCK_REF, current, mine)) return held(mine);
    }
    await clock.sleep(POLL_MS);
  }

  function held(initial: string): MergeLock {
    let sha = initial;
    let lost = false;
    // Renewals run one at a time, so the heartbeat cannot race an explicit renewal.
    let queue: Promise<unknown> = Promise.resolve();
    const serial = <T>(fn: () => Promise<T>): Promise<T> => {
      const result = queue.then(fn);
      queue = result.catch(() => {});
      return result;
    };
    const renew = () =>
      serial(async () => {
        if (lost) return false;
        const next = await nextCommit();
        if (await gh.updateRef(MERGE_LOCK_REF, sha, next)) sha = next;
        else lost = true;
        return !lost;
      });
    // A failed heartbeat is not fatal: ownership is rechecked before the push and the merge.
    const stop = clock.every(HEARTBEAT_MS, async () => void (await renew().catch(() => {})));
    return {
      renew,
      release: () =>
        serial(async () => {
          stop();
          await gh.deleteRefIfMatches(MERGE_LOCK_REF, sha);
        }),
    };
  }
}

// Releases the lock a stopped session left behind, if it still holds it.
export async function releaseMergeLockOf(gh: GitHubPort, holder: string): Promise<void> {
  const current = await gh.readRef(MERGE_LOCK_REF);
  if (current !== null && (await gh.readLockCommit(current)).holder === holder) {
    await gh.deleteRefIfMatches(MERGE_LOCK_REF, current);
  }
}
