// Interruption counts per issue, shared by every founder's laptop (ADR 0014). Each issue has one ref in the
// state repository, pointing at a record of how many counted interruptions it has had and which claims they were.
// Naming the claims makes counting idempotent: a retry after GitHub could not be reached counts the same claim once.
import type { StateRepo } from "./state-repo.js";

export interface InterruptionRecord {
  count: number;
  claims: string[]; // the claim commits already counted
}

export interface InterruptionLedger {
  count(issueNumber: number): Promise<number>;
  // Counts one interruption of a claim, and returns the total after it.
  record(issueNumber: number, claimSha: string): Promise<number>;
  // Starts an issue's count again, when it goes to a human.
  clear(issueNumber: number): Promise<void>;
}

export const interruptionRef = (target: string, issueNumber: number): string =>
  `refs/factory/interruptions/${target.replace("/", "--")}/${issueNumber}`;

export function stateLedger(repo: StateRepo, target: string): InterruptionLedger {
  const ref = (n: number) => interruptionRef(target, n);
  const read = async (n: number): Promise<{ sha: string; record: InterruptionRecord } | null> => {
    const sha = await repo.readRef(ref(n));
    return sha === null ? null : { sha, record: await repo.readRecord<InterruptionRecord>(sha) };
  };
  return {
    count: async (n) => (await read(n))?.record.count ?? 0,
    record: async (n, claimSha) => {
      // Compare-and-set: another laptop may count at the same time, in which case this one reads again.
      for (;;) {
        const current = await read(n);
        if (current === null) {
          const next: InterruptionRecord = { count: 1, claims: [claimSha] };
          if (await repo.createRefIfAbsent(ref(n), await repo.createRecord(next))) return 1;
          continue;
        }
        if (current.record.claims.includes(claimSha)) return current.record.count;
        const next: InterruptionRecord = {
          count: current.record.count + 1,
          claims: [...current.record.claims, claimSha],
        };
        if (await repo.updateRef(ref(n), current.sha, await repo.createRecord(next))) return next.count;
      }
    },
    clear: async (n) => {
      const current = await repo.readRef(ref(n));
      if (current !== null) await repo.deleteRefIfMatches(ref(n), current);
    },
  };
}
