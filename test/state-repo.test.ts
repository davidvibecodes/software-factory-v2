// Runs the real adapter against a local bare repository, so the compare-and-set pushes are tested for real.
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { realStateRepo } from "../src/real/state-repo.js";

describe("real state repository over a local remote", () => {
  let repo: ReturnType<typeof realStateRepo>;

  beforeAll(() => {
    process.env.GIT_AUTHOR_NAME = process.env.GIT_COMMITTER_NAME = "test";
    process.env.GIT_AUTHOR_EMAIL = process.env.GIT_COMMITTER_EMAIL = "test@example.invalid";
    const root = mkdtempSync(join(tmpdir(), "state-repo-"));
    const remote = join(root, "remote.git");
    const clone = join(root, "clone");
    execFileSync("git", ["init", "--bare", "-q", remote]);
    execFileSync("git", ["clone", "-q", remote, clone], { stdio: "ignore" });
    repo = realStateRepo(clone);
  });

  it("creates a ref only if it is absent", async () => {
    const ref = "refs/factory/test/create";
    const sha = await repo.createRecord({ n: 1 });
    expect(await repo.createRefIfAbsent(ref, sha)).toBe(true);
    expect(await repo.createRefIfAbsent(ref, sha)).toBe(false);
    expect(await repo.readRef(ref)).toBe(sha);
  });

  it("moves a ref only if it still holds the expected value", async () => {
    const ref = "refs/factory/test/update";
    const a = await repo.createRecord({ n: 2 });
    const b = await repo.createRecord({ n: 3 });
    const c = await repo.createRecord({ n: 4 });
    await repo.createRefIfAbsent(ref, a);
    expect(await repo.updateRef(ref, b, c)).toBe(false);
    expect(await repo.readRef(ref)).toBe(a);
    expect(await repo.updateRef(ref, a, b)).toBe(true);
    expect(await repo.readRef(ref)).toBe(b);
  });

  it("deletes a ref only if it still holds the expected value", async () => {
    const ref = "refs/factory/test/delete";
    const a = await repo.createRecord({ n: 5 });
    const b = await repo.createRecord({ n: 6 });
    await repo.createRefIfAbsent(ref, a);
    await repo.updateRef(ref, a, b);
    expect(await repo.deleteRefIfMatches(ref, a)).toBe(false);
    expect(await repo.deleteRefIfMatches(ref, b)).toBe(true);
    expect(await repo.readRef(ref)).toBeNull();
  });

  it("lists only the refs under the prefix", async () => {
    const sha = await repo.createRecord({ n: 7 });
    await repo.createRefIfAbsent("refs/factory/test/list/markers/one", sha);
    await repo.createRefIfAbsent("refs/factory/test/list/markers/two", sha);
    await repo.createRefIfAbsent("refs/factory/test/list/other", sha);
    expect((await repo.listRefs("refs/factory/test/list/markers/")).sort()).toEqual([
      "refs/factory/test/list/markers/one",
      "refs/factory/test/list/markers/two",
    ]);
  });

  it("round-trips a record through a commit", async () => {
    const sha = await repo.createRecord({ founder: "alice", heartbeat: 42 });
    expect(await repo.readRecord<{ founder: string; heartbeat: number }>(sha)).toMatchObject({
      founder: "alice",
      heartbeat: 42,
    });
  });
});
