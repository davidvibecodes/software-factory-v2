// The GitHub boundary over the founder's own `gh` login. Refs go through git in the factory's clone,
// because only a push can update or delete a ref conditionally on its current value.
import type { InlineComment } from "../agent.js";
import type { CheckStatus, ClaimInfo, GitHubPort, Issue, LockInfo, MergeResult, Permission } from "../github.js";
import { humanApproved } from "../approval.js";
import { exec, git, must } from "./exec.js";

const NO_CHECKS_GRACE_MS = 60_000;

export async function api<T = any>(path: string, method = "GET", body?: unknown): Promise<T> {
  const args = ["api", "-X", method, path, ...(body === undefined ? [] : ["--input", "-"])];
  const out = await must("gh", args, { input: body === undefined ? undefined : JSON.stringify(body) });
  return (out ? JSON.parse(out) : null) as T;
}

export async function pages<T = any>(path: string): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; ; page++) {
    const batch = await api<T[]>(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
    all.push(...batch);
    if (batch.length < 100) return all;
  }
}

const notFound = (error: unknown): boolean => /HTTP 404|Not Found/.test(String(error));

export function realGitHub(repo: string, clone: string): GitHubPort {
  const base = `repos/${repo}`;
  const owner = repo.split("/")[0];
  const permissions = new Map<string, Permission>();
  const noChecksSince = new Map<string, number>();

  const permission = async (user: string): Promise<Permission> => {
    const known = permissions.get(user);
    if (known) return known;
    let value: Permission = "none";
    try {
      const found = await api(`${base}/collaborators/${encodeURIComponent(user)}/permission`);
      value = (["maintain", "triage"].includes(found.role_name) ? found.role_name : found.permission) as Permission;
    } catch (error) {
      if (!notFound(error)) throw error;
    }
    permissions.set(user, value);
    return value;
  };

  const toIssue = async (raw: any): Promise<Issue> => {
    const open = raw.state === "open";
    const comments: Issue["comments"] = [];
    for (const c of open && raw.comments ? await pages(`${base}/issues/${raw.number}/comments`) : []) {
      comments.push({ author: c.user.login, authorPermission: await permission(c.user.login), body: c.body ?? "" });
    }
    const blockedBy = open ? await pages(`${base}/issues/${raw.number}/dependencies/blocked_by`) : [];
    const subIssues = open ? await pages(`${base}/issues/${raw.number}/sub_issues`) : [];
    return {
      openSubIssues: subIssues.filter((s: any) => s.state === "open").length,
      number: raw.number,
      body: raw.body ?? "",
      state: raw.state,
      stateReason: raw.state_reason === "not_planned" ? "not_planned" : open ? null : "completed",
      labels: raw.labels.map((l: any) => l.name),
      assignees: raw.assignees.map((a: any) => a.login),
      authorPermission: await permission(raw.user.login),
      blockedBy: blockedBy.map((b: any) => b.number),
      comments,
    };
  };

  const readRef = async (ref: string): Promise<string | null> =>
    (await git(clone, "ls-remote", "origin", ref)).split(/\s/)[0] || null;

  // `expected` is empty when the ref must not exist yet.
  const pushRef = async (ref: string, expected: string, source: string): Promise<boolean> => {
    const result = await exec("git", ["push", `--force-with-lease=${ref}:${expected}`, "origin", `${source}:${ref}`], {
      cwd: clone,
    });
    if (result.code === 0) return true;
    if (/rejected|stale info|already exists|cannot lock ref/.test(result.stderr)) return false;
    throw new Error(`git push of ${ref} failed: ${result.stderr.trim()}`);
  };

  // A parentless commit of the empty tree whose message carries the record.
  const recordCommit = async (record: object): Promise<string> => {
    const tree = await must("git", ["mktree"], { cwd: clone, input: "" });
    const message = JSON.stringify({ ...record, nonce: `${Date.now()}-${Math.random()}` });
    return git(clone, "commit-tree", tree, "-m", message);
  };
  const readRecord = async <T>(sha: string): Promise<T> => {
    if ((await exec("git", ["cat-file", "-e", sha], { cwd: clone })).code !== 0) {
      await git(clone, "fetch", "--no-tags", "origin", sha);
    }
    return JSON.parse(await git(clone, "log", "-1", "--format=%B", sha)) as T;
  };

  const findPr = async (branch: string): Promise<number | null> =>
    (await api<any[]>(`${base}/pulls?state=open&head=${owner}:${encodeURIComponent(branch)}`))[0]?.number ?? null;

  const issues = async () => (await pages(`${base}/issues?state=open`)).filter((i: any) => !i.pull_request);

  return {
    listIssues: async () => {
      const all: Issue[] = [];
      for (const raw of await issues()) all.push(await toIssue(raw));
      return all;
    },
    getIssue: async (n) => toIssue(await api(`${base}/issues/${n}`)),
    createRefIfAbsent: (ref, sha) => pushRef(ref, "", sha),
    deleteRef: async (ref) => {
      const current = await readRef(ref);
      if (current) await pushRef(ref, current, "");
    },
    updateRef: (ref, expected, next) => pushRef(ref, expected, next),
    deleteRefIfMatches: (ref, expected) => pushRef(ref, expected, ""),
    readRef,
    listRefs: async (prefix) =>
      (await git(clone, "ls-remote", "origin", `${prefix}*`)).split("\n").filter(Boolean).map((l) => l.split(/\s/)[1]),
    createLockCommit: (info: LockInfo) => recordCommit(info),
    readLockCommit: (sha) => readRecord<LockInfo>(sha),
    createClaimCommit: (info: ClaimInfo) => recordCommit(info),
    readClaimCommit: (sha) => readRecord<ClaimInfo>(sha),

    assign: async (n, user) => void (await api(`${base}/issues/${n}/assignees`, "POST", { assignees: [user] })),
    unassign: async (n, user) => void (await api(`${base}/issues/${n}/assignees`, "DELETE", { assignees: [user] })),
    setLabels: async (n, add, remove) => {
      if (add.length) await api(`${base}/issues/${n}/labels`, "POST", { labels: add });
      for (const label of remove) {
        await api(`${base}/issues/${n}/labels/${encodeURIComponent(label)}`, "DELETE").catch((e) => {
          if (!notFound(e)) throw e;
        });
      }
    },
    comment: async (n, body) => void (await api(`${base}/issues/${n}/comments`, "POST", { body })),
    findIssueByTitle: async (title) => (await issues()).find((i: any) => i.title === title)?.number ?? null,
    createIssue: async (title, body) => (await api(`${base}/issues`, "POST", { title, body })).number,

    defaultBranchSha: async () => (await git(clone, "ls-remote", "origin", "HEAD")).split(/\s/)[0],
    checkStatus: async (head): Promise<CheckStatus> => {
      const runs = (await api(`${base}/commits/${head}/check-runs?per_page=100`)).check_runs as any[];
      const statuses = (await api(`${base}/commits/${head}/status?per_page=100`)).statuses as any[];
      if (!runs.length && !statuses.length) {
        // Checks take a moment to register, so "none" counts only after a grace period.
        const since = noChecksSince.get(head) ?? Date.now();
        noChecksSince.set(head, since);
        return Date.now() - since >= NO_CHECKS_GRACE_MS ? "green" : "pending";
      }
      const bad = (c: string) => !["success", "neutral", "skipped"].includes(c);
      if (runs.some((r) => r.status === "completed" && bad(r.conclusion))) return "red";
      if (statuses.some((s) => s.state === "failure" || s.state === "error")) return "red";
      const waiting = runs.some((r) => r.status !== "completed") || statuses.some((s) => s.state === "pending");
      return waiting ? "pending" : "green";
    },
    markReady: async (pr) => void (await must("gh", ["pr", "ready", String(pr), "--repo", repo])),
    squashMerge: async (pr, head): Promise<MergeResult> => {
      try {
        await api(`${base}/pulls/${pr}/merge`, "PUT", { sha: head, merge_method: "squash" });
        return "merged";
      } catch (error) {
        const text = String(error);
        if (/approving review|review is required|Waiting on .*review/i.test(text)) return "approval-required";
        if (/Base branch was modified/i.test(text)) return "base-moved";
        if (/Head branch was modified|HTTP 409/i.test(text)) return "head-moved";
        throw error;
      }
    },
    deleteBranch: async (branch) => {
      const result = await exec("git", ["push", "origin", "--delete", branch], { cwd: clone });
      // The repository may already delete merged branches itself.
      if (result.code !== 0 && !/remote ref does not exist/.test(result.stderr)) {
        throw new Error(`could not delete ${branch}: ${result.stderr.trim()}`);
      }
    },
    findPr,
    createDraftPr: async (branch, title, body) => {
      const repository = await api(base);
      const pr = await api(`${base}/pulls`, "POST", {
        title, body, head: branch, base: repository.default_branch, draft: true,
      });
      return pr.number;
    },
    reviewPr: async (pr, summary, inline: InlineComment[]) => {
      const post = (comments: object[]) =>
        api(`${base}/pulls/${pr}/reviews`, "POST", { event: "COMMENT", body: summary, comments });
      try {
        await post(inline.map((c) => ({ ...c, side: "RIGHT" })));
      } catch {
        // GitHub refuses the whole review when a line is outside the diff.
        await post([]);
      }
    },
    approved: async (pr) => humanApproved(await pages(`${base}/pulls/${pr}/reviews`)),
    closePr: async (pr) => void (await api(`${base}/pulls/${pr}`, "PATCH", { state: "closed" })),
    openWriterPrCloses: async () => {
      const [o, name] = repo.split("/");
      const query = `query($o:String!,$n:String!){repository(owner:$o,name:$n){pullRequests(states:OPEN,first:100){nodes{
        headRefName author{login} closingIssuesReferences(first:20){nodes{number}}}}}}`;
      const data = await api("graphql", "POST", { query, variables: { o, n: name } });
      const result: { issue: number; branch: string }[] = [];
      for (const pr of data.data.repository.pullRequests.nodes) {
        if (!pr.author || !["admin", "maintain", "write"].includes(await permission(pr.author.login))) continue;
        for (const i of pr.closingIssuesReferences.nodes) result.push({ issue: i.number, branch: pr.headRefName });
      }
      return result;
    },
  };
}
