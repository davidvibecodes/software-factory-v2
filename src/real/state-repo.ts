// The state repository over the founder's `gh` login. Refs go through git in a local clone, because only
// a push can change a ref conditionally on its current value (the same approach as real/github.ts).
import type { StateRepo } from "../state-repo.js";
import { exec, git, must } from "./exec.js";

export function realStateRepo(clone: string): StateRepo {
  // `expected` is empty when the ref must not exist yet.
  const pushRef = async (ref: string, expected: string, source: string): Promise<boolean> => {
    const result = await exec("git", ["push", `--force-with-lease=${ref}:${expected}`, "origin", `${source}:${ref}`], {
      cwd: clone,
    });
    if (result.code === 0) return true;
    if (/rejected|stale info|already exists|cannot lock ref/.test(result.stderr)) return false;
    throw new Error(`git push of ${ref} failed: ${result.stderr.trim()}`);
  };

  const readRef = async (ref: string): Promise<string | null> => {
    const lines = (await git(clone, "ls-remote", "origin", ref)).split("\n").filter(Boolean);
    const match = lines.find((line) => line.split(/\s+/)[1] === ref);
    return match ? match.split(/\s+/)[0] : null;
  };

  return {
    readRef,
    listRefs: async (prefix) =>
      (await git(clone, "ls-remote", "origin", `${prefix}*`))
        .split("\n")
        .filter(Boolean)
        .map((line) => line.split(/\s+/)[1]),
    // An empty lease does not reject a push of the commit the ref already holds, so check first.
    createRefIfAbsent: async (ref, sha) => (await readRef(ref)) === null && (await pushRef(ref, "", sha)),
    updateRef: (ref, expected, next) => pushRef(ref, expected, next),
    deleteRefIfMatches: (ref, expected) => pushRef(ref, expected, ""),

    // A parentless commit of the empty tree. The nonce keeps two identical records from making the same commit.
    createRecord: async (record) => {
      const tree = await must("git", ["mktree"], { cwd: clone, input: "" });
      const message = JSON.stringify({ ...record, nonce: `${Date.now()}-${Math.random()}` });
      return git(clone, "commit-tree", tree, "-m", message);
    },
    readRecord: async <T>(sha: string): Promise<T> => {
      if ((await exec("git", ["cat-file", "-e", sha], { cwd: clone })).code !== 0) {
        await git(clone, "fetch", "--no-tags", "origin", sha);
      }
      return JSON.parse(await git(clone, "log", "-1", "--format=%B", sha)) as T;
    },
  };
}
