import type { InlineComment, RunKind } from "./agent.js";

// What has already been done for an issue, so that a resumed issue does not repeat it.
// A step or attempt is recorded only once its run has finished, so an interruption uses none.
export interface Progress {
  started: boolean; // the working copy exists
  commits: number;
  implemented: boolean;
  review?: { summary?: string; inline?: InlineComment[] };
  checked?: boolean; // the check passed before the pull request
  reviewPosted: boolean;
  checkFixUsed: boolean;
  mergeFixUsed: boolean;
  interrupted?: { kind: RunKind; sessionId: string };
}

export const newProgress = (): Progress => ({
  started: false,
  commits: 0,
  implemented: false,
  reviewPosted: false,
  checkFixUsed: false,
  mergeFixUsed: false,
});
