// Handover: saved work goes to another founder. The handover comment names the branch and the issue text the work was
// built from. It stays pending until the issue closes or goes to a human, so a resumed issue that is interrupted again
// is still resumed from its branch rather than built from scratch.
import { FACTORY_MARKER, factoryComment } from "./factory-comment.js";
import type { Issue } from "./github.js";
import { newProgress, type Progress } from "./progress.js";

const HANDED = /Handed over: saved work is on `(factory\/[^`]+)` for issue text `([0-9a-f]{64})`/;

export interface PendingHandover {
  branch: string;
  textHash: string;
}

export function handoverComment(branch: string, textHash: string): string {
  return factoryComment(
    `Handed over: saved work is on \`${branch}\` for issue text \`${textHash}\`, with its draft pull request. A founder's session can resume it from there.`,
  );
}

// The latest handover in the factory's own comments, or null. A person's comment that quotes one does not count.
export function pendingHandover(issue: Pick<Issue, "comments">): PendingHandover | null {
  let pending: PendingHandover | null = null;
  for (const comment of issue.comments) {
    if (!comment.body.includes(FACTORY_MARKER)) continue;
    const handed = comment.body.match(HANDED);
    if (handed) pending = { branch: handed[1], textHash: handed[2] };
  }
  return pending;
}

// Progress for a resumed issue: its implement run and review were done before the handover, and its check runs again.
export function resumedProgress(): Progress {
  return { ...newProgress(), implemented: true, commits: 1, review: {} };
}
