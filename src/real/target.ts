// Preflight's and onboarding's view of one target.
import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { writeLog } from "../logs.js";
import type { TargetProbes } from "../probes.js";
import { parseCommands } from "../target-contract.js";
import { exec, git, must } from "./exec.js";
import { api, pages } from "./github.js";
import { fetchDefault, runOnCleanCopy, show, type TargetDirs } from "./workspace.js";

export function realTargetProbes(repo: string, dirs: TargetDirs, tag: string): TargetProbes {
  const ensureClone = async (): Promise<void> => {
    if (!existsSync(`${dirs.clone}/.git`)) {
      mkdirSync(dirname(dirs.clone), { recursive: true });
      await must("gh", ["repo", "clone", repo, dirs.clone]);
    }
    // The factory's own clone follows the default branch, so that its ignore rules are current.
    await git(dirs.clone, "checkout", "--quiet", "--force", "--detach", await fetchDefault(dirs.clone));
  };
  const from = async () => fetchDefault(dirs.clone);

  return {
    ensureClone,
    info: async () => {
      const repository = await api(`repos/${repo}`);
      const p = repository.permissions ?? {};
      const permission = p.admin ? "admin" : p.maintain ? "maintain" : p.push ? "write" : p.triage ? "triage" : "read";
      const branch = encodeURIComponent(repository.default_branch);
      const rules = await api<any[]>(`repos/${repo}/rules/branches/${branch}`).catch(() => []);
      const protection = await api(`repos/${repo}/branches/${branch}/protection`).catch(() => null);
      const approvals = [
        protection?.required_pull_request_reviews?.required_approving_review_count,
        ...rules.map((r) => r.parameters?.required_approving_review_count),
      ];
      return {
        permission,
        issuesEnabled: repository.has_issues,
        squashAllowed: repository.allow_squash_merge !== false,
        requiresApproval: approvals.some((n) => n > 0),
        labels: (await pages(`repos/${repo}/labels`)).map((l: any) => l.name),
      };
    },
    readDefaultBranch: async (path) => show(dirs.clone, await from(), path),
    isIgnored: async (path) => (await exec("git", ["check-ignore", "-q", "--", path], { cwd: dirs.clone })).code === 0,
    runOnDefaultBranch: async (commands) => {
      const base = await from();
      const parsed = parseCommands((await show(dirs.clone, base, "docs/agents/commands.md")) ?? "");
      const untracked = typeof parsed === "string" ? [] : parsed.untracked;
      return runOnCleanCopy(dirs, tag, base, { ...commands, untracked }, (text) =>
        void writeLog(dirs.logs, 0, "preflight.log", text),
      );
    },
    createLabel: async (name) => void (await api(`repos/${repo}/labels`, "POST", { name, color: "ededed" })),
  };
}
