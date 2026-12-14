// The state repository boundary: presence markers and interruption counts (ADR 0014).
// Every ref write is compare-and-set, the same rule as the merge lock. Tests use FakeStateRepo.

export interface StateRepo {
  readRef(ref: string): Promise<string | null>;
  // The full names of the refs under a prefix.
  listRefs(prefix: string): Promise<string[]>;
  // Creates the ref only if it does not exist yet.
  createRefIfAbsent(ref: string, sha: string): Promise<boolean>;
  // Each of these applies only if the ref still holds `expected`.
  updateRef(ref: string, expected: string, next: string): Promise<boolean>;
  deleteRefIfMatches(ref: string, expected: string): Promise<boolean>;
  // A new commit, unique to this call, whose message carries the record.
  createRecord(record: object): Promise<string>;
  readRecord<T>(sha: string): Promise<T>;
}
