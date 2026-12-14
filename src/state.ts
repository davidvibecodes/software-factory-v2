import type { Progress } from "./progress.js";

// What this laptop remembers about a target, kept in the founder's project folder.

export interface IssueState {
  claimSha?: string; // set while this laptop holds the claim
  founder?: string;
  sessionId?: string; // of the claiming session, which also names its merge lock
  textHash: string;
  interruptions: number; // counted ones only
  pendingCause?: string; // an interruption already counted whose release has not reached GitHub
  branch?: string; // where handed-over work lives, when this laptop resumed it
  approved?: boolean; // claimed as the merge-only pass of an approved pull request: a release sends it back to waiting
  progress?: Progress;
}

export interface State {
  guard?: { pid: number; bootId: string };
  issues: Record<number, IssueState>;
}

export interface StateStore {
  read(): Promise<State>;
  write(state: State): Promise<void>;
}
