import type { Issue, Permission } from "./github.js";

const WRITERS: ReadonlySet<Permission> = new Set<Permission>(["admin", "maintain", "write"]);

export const isWriter = (permission: Permission): boolean => WRITERS.has(permission);

// What the agent is given to read: the body and the comments of users with write access.
export function filteredIssueText(issue: Issue): string {
  const comments = issue.comments
    .filter((c) => isWriter(c.authorPermission))
    .map((c) => `## Comment by ${c.author}\n\n${c.body}`);
  return [`# Issue #${issue.number}`, issue.body, ...comments].join("\n\n");
}
