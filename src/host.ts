// The laptop boundary. Tests use FakeHost.

export interface Host {
  readonly pid: number;
  bootId(): Promise<string>;
  isAlive(pid: number): Promise<boolean>;
  stopTaggedProcesses(): Promise<void>;
  removeStaleGitLocks(): Promise<void>;
}
