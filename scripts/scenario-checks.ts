// The judging part of the real-agent scenarios, kept apart from the part that touches GitHub.

export interface LeftoverView {
  processes: number[]; // carrying the target's run tag
  refs: string[]; // under refs/factory/
  labelled: { issue: number; labels: string[] }[];
  workingCopies: string[];
  saved: number[]; // issues the factory remembers unfinished work for
}

// agent:blocked stays on an issue handed to a human, so it is not a leftover.
const RUNNING_LABELS = ["agent:implement", "agent:review"];

export function findLeftovers(view: LeftoverView): string[] {
  // Only a merge or a needs-info removes a working copy; saved work and a human's issue keep theirs.
  const handedOver = view.labelled.filter((i) => i.labels.includes("ready-for-human")).map((i) => i.issue);
  const kept = [...handedOver, ...view.saved].map((n) => `issue-${n}`);
  return [
    ...view.processes.map((pid) => `process ${pid} is still running`),
    ...view.refs.map((ref) => `ref ${ref} still exists`),
    ...view.labelled.flatMap(({ issue, labels }) =>
      labels.filter((l) => RUNNING_LABELS.includes(l)).map((l) => `#${issue} still has ${l}`),
    ),
    ...view.workingCopies.filter((name) => !kept.includes(name)).map((name) => `working copy ${name} still exists`),
  ];
}

export interface Claim {
  claim: string;
  verdict: "VERIFIED" | "FAILED" | "UNVERIFIABLE";
  note?: string;
}

export const passed = (claims: Claim[]): boolean => claims.length > 0 && claims.every((c) => c.verdict === "VERIFIED");

const cell = (text: string): string => text.replace(/\s*\n\s*/g, " ").replaceAll("|", "\\|");

export function renderScenarioReport(title: string, targets: string[], claims: Claim[]): string {
  return [
    `## ${title}`,
    "",
    `Targets: ${targets.join(", ")}`,
    "",
    "| Claim | Verdict | Note |",
    "| --- | --- | --- |",
    ...claims.map((c) => `| ${cell(c.claim)} | ${c.verdict} | ${cell(c.note ?? "")} |`),
    "",
  ].join("\n");
}
