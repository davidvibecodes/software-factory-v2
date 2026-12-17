// The sync's git and GitHub calls, over the founder's `gh` login. Clones go through gh, so private repositories work.
import { existsSync, readFileSync } from "node:fs";
import type { RepoPort } from "../repo-sync.js";
import { api } from "./github.js";
import { exec, git, must } from "./exec.js";

export function realRepoPort(): RepoPort {
  return {
    fetch: async (repo, dir) => {
      if (!existsSync(`${dir}/.git`)) await must("gh", ["repo", "clone", repo, dir, "--", "--quiet"]);
      await git(dir, "fetch", "--quiet", "--tags", "origin");
    },

    commitOfTag: async (dir, tag) => {
      const result = await exec("git", ["rev-parse", "--verify", "--quiet", `refs/tags/${tag}^{commit}`], { cwd: dir });
      return result.code === 0 ? result.stdout.trim() : null;
    },

    readFile: async (dir, path) => {
      const full = `${dir}/${path}`;
      return existsSync(full) ? readFileSync(full, "utf8") : null;
    },

    isDirty: async (dir) => existsSync(`${dir}/.git`) && (await git(dir, "status", "--porcelain")) !== "",

    checkout: async (dir, commit) => void (await git(dir, "checkout", "--quiet", "--detach", commit)),

    permission: async (repo) => {
      try {
        const found = await api<any>(`repos/${repo}`);
        const p = found.permissions ?? {};
        if (p.admin) return "admin";
        if (p.maintain) return "maintain";
        if (p.push) return "write";
        if (p.triage) return "triage";
        return p.pull ? "read" : "none";
      } catch (error) {
        if (/HTTP 404|Not Found/.test(String(error))) return "none";
        throw error;
      }
    },
  };
}
