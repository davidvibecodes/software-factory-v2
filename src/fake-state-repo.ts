import type { StateRepo } from "./state-repo.js";

// In-memory state repository with the same compare-and-set rule as the real one.
// `offline` makes every call fail, as when GitHub cannot be reached.
export class FakeStateRepo implements StateRepo {
  readonly refs = new Map<string, string>();
  offline = false;
  private readonly records = new Map<string, object>();

  private check(): void {
    if (this.offline) throw new Error("the state repository cannot be reached");
  }

  async readRef(ref: string): Promise<string | null> {
    this.check();
    return this.refs.get(ref) ?? null;
  }

  async listRefs(prefix: string): Promise<string[]> {
    this.check();
    return [...this.refs.keys()].filter((r) => r.startsWith(prefix));
  }

  async createRefIfAbsent(ref: string, sha: string): Promise<boolean> {
    this.check();
    if (this.refs.has(ref)) return false;
    this.refs.set(ref, sha);
    return true;
  }

  async updateRef(ref: string, expected: string, next: string): Promise<boolean> {
    this.check();
    if (this.refs.get(ref) !== expected) return false;
    this.refs.set(ref, next);
    return true;
  }

  async deleteRefIfMatches(ref: string, expected: string): Promise<boolean> {
    this.check();
    if (this.refs.get(ref) !== expected) return false;
    this.refs.delete(ref);
    return true;
  }

  async createRecord(record: object): Promise<string> {
    this.check();
    const sha = `state-${this.records.size + 1}`;
    this.records.set(sha, structuredClone(record));
    return sha;
  }

  async readRecord<T>(sha: string): Promise<T> {
    this.check();
    const record = this.records.get(sha);
    if (record === undefined) throw new Error(`no record ${sha}`);
    return structuredClone(record) as T;
  }
}
