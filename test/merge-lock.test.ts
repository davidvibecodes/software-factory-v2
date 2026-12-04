import { describe, expect, it } from "vitest";
import { FakeClock } from "../src/fake-clock.js";
import { FakeGitHub } from "../src/fake-github.js";
import { acquireMergeLock, LEASE_MS, MERGE_LOCK_REF } from "../src/merge-lock.js";

describe("merge lock", () => {
  it("makes a second session wait until the first releases", async () => {
    const gh = new FakeGitHub();
    const clock = new FakeClock();
    const first = await acquireMergeLock(gh, clock, "a");
    clock.every(60_000, async () => first.release());
    await acquireMergeLock(gh, clock, "b");
    expect(clock.now()).toBeGreaterThanOrEqual(60_000);
    expect((await gh.readLockCommit(gh.refs.get(MERGE_LOCK_REF)!)).holder).toBe("b");
  });

  it("keeps the lease alive while the holder is working", async () => {
    const gh = new FakeGitHub();
    const clock = new FakeClock();
    const lock = await acquireMergeLock(gh, clock, "a");
    await clock.sleep(LEASE_MS * 3);
    expect((await gh.readLockCommit(gh.refs.get(MERGE_LOCK_REF)!)).expiresAt).toBeGreaterThan(clock.now());
    expect(await lock.renew()).toBe(true);
  });

  it("is taken over once the lease expires, and the old holder cannot renew or delete it", async () => {
    const gh = new FakeGitHub();
    const clock = new FakeClock();
    const old = await acquireMergeLock(gh, clock, "a");
    clock.jump(LEASE_MS + 1); // the holder's laptop slept
    await acquireMergeLock(gh, clock, "b");
    const theirs = gh.refs.get(MERGE_LOCK_REF);
    expect(await old.renew()).toBe(false);
    await old.release();
    expect(gh.refs.get(MERGE_LOCK_REF)).toBe(theirs);
  });
});
