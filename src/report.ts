import { factoryComment } from "./factory-comment.js";
import type { GitHubPort } from "./github.js";
import type { SessionReport } from "./session.js";

export const REPORT_ISSUE_TITLE = "factory sessions";

// What GitHub receives: the outcome of each issue and the saved work, with no token counts or usage. Those stay in the
// saved report on this laptop and in the presence marker (spec: What GitHub receives).
export function renderPosted(report: Omit<SessionReport, "text">): string {
  const lines = [`Stopped: ${report.stopped}`, "", "Issues:"];
  for (const i of report.issues) {
    lines.push(`- #${i.number}: ${i.outcome}${i.reason ? ` (${i.reason})` : ""}`);
    if (i.dropped.length) lines.push(`  - dropped changes to locked content: ${i.dropped.join(", ")}`);
  }
  if (!report.issues.length) lines.push("- none");
  lines.push("", `Saved work: ${report.savedWork.map((n) => `#${n}`).join(", ") || "none"}`);
  return lines.join("\n");
}

// The saved report: everything in the posted one, plus the runs and the usage at start and end.
export function renderReport(report: Omit<SessionReport, "text">): string {
  const percent = (w: Record<string, number>) =>
    Object.entries(w)
      .map(([name, used]) => `${name} ${Math.round(used * 100)}%`)
      .join(", ") || "not reported";
  const runs = report.runs.map((r) => `- #${r.issue} ${r.kind}: ${r.tokens ?? "unknown"} tokens`);
  return [
    renderPosted(report),
    "",
    "Runs:",
    ...runs,
    "",
    `Usage at start: ${percent(report.windows.start)}`,
    `Usage at end: ${percent(report.windows.end)}`,
  ].join("\n");
}

// Posts to the one standing issue in the target, creating it without labels if it is missing.
export async function postReport(gh: GitHubPort, text: string): Promise<void> {
  const number =
    (await gh.findIssueByTitle(REPORT_ISSUE_TITLE)) ??
    (await gh.createIssue(REPORT_ISSUE_TITLE, factoryComment("Reports from factory sessions are posted here.")));
  await gh.comment(number, factoryComment(text));
}
