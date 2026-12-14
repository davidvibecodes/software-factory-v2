import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FakeClock } from "../src/fake-clock.js";
import { FakeLaptop } from "../src/fake-probes.js";
import { FakeRepoPort } from "../src/fake-repo-sync.js";
import { MARKER_CYCLE_MS } from "../src/marker.js";
import {
  ALL_REPOS,
  copyReport,
  FACTORY_VERSION,
  makeCopies,
  PROGRESS_REPO,
  readSyncRecord,
  SKILLS_REPO,
  STATE_REPO,
  syncCopies,
  type SyncRecord,
} from "../src/repo-sync.js";
import { paths, syncedRecord } from "./onboarding-harness.js";

// The progress repository's stable tag points at p1, whose skills.pin names v1; the skills repository tags v1 at s1.
function publishUpstream(port: FakeRepoPort): void {
  port.release(PROGRESS_REPO, "p1", { "skills.pin": "v1\n" }, "stable");
  port.release(SKILLS_REPO, "s1", {}, "v1");
  port.release(STATE_REPO, "st1", {});
}

const readRecord = async (fs: FakeLaptop): Promise<SyncRecord> => (await readSyncRecord(fs, paths))!;

describe("syncing the copies", () => {
  it("follows the stable tag and the skills pin, clones the state repository, and records access", async () => {
    const fs = new FakeLaptop();
    const port = new FakeRepoPort();
    publishUpstream(port);

    expect(await syncCopies(port, fs, paths, 1000)).toEqual([]);

    const record = await readRecord(fs);
    expect(record.repos[PROGRESS_REPO]).toMatchObject({ commit: "p1", tag: "stable", syncedAt: 1000 });
    expect(record.repos[SKILLS_REPO]).toMatchObject({ commit: "s1", tag: "v1", syncedAt: 1000 });
    expect(port.copies.get(paths.stateCopy)).toBeDefined();
    expect(Object.keys(record.access).sort()).toEqual([...ALL_REPOS].sort());
    expect(Object.values(record.access).every((a) => a.permission === "write")).toBe(true);
  });

  it("keeps the last good copy when the stable tag disappears, and says so", async () => {
    const fs = new FakeLaptop();
    const port = new FakeRepoPort();
    publishUpstream(port);
    await syncCopies(port, fs, paths, 1000);

    port.upstream.get(PROGRESS_REPO)!.tags.delete("stable");
    port.release(PROGRESS_REPO, "p2", { "skills.pin": "v1\n" });
    const lines = await syncCopies(port, fs, paths, 2000);

    expect(lines.join("\n")).toContain("the tag stable does not exist");
    expect(port.copies.get(paths.progressCopy)?.commit).toBe("p1");
    const record = await readRecord(fs);
    expect(record.repos[PROGRESS_REPO]).toMatchObject({ commit: "p1", syncedAt: 1000, failure: expect.any(String) });
  });

  it("does not move a copy that has local changes", async () => {
    const fs = new FakeLaptop();
    const port = new FakeRepoPort();
    publishUpstream(port);
    await syncCopies(port, fs, paths, 1000);

    port.copies.get(paths.progressCopy)!.dirty = true;
    port.release(PROGRESS_REPO, "p2", { "skills.pin": "v1\n" }, "stable");
    const lines = await syncCopies(port, fs, paths, 2000);

    expect(lines.join("\n")).toContain("the copy has local changes");
    expect(port.copies.get(paths.progressCopy)?.commit).toBe("p1");
  });

  it("moves the skills copy to the pin the progress copy names, and only to a tag that exists", async () => {
    const fs = new FakeLaptop();
    const port = new FakeRepoPort();
    publishUpstream(port);
    await syncCopies(port, fs, paths, 1000);

    port.release(SKILLS_REPO, "s2", {}, "v2");
    port.release(PROGRESS_REPO, "p2", { "skills.pin": "v2\n" }, "stable");
    expect(await syncCopies(port, fs, paths, 2000)).toEqual([]);
    expect(port.copies.get(paths.skillsCopy)?.commit).toBe("s2");

    port.release(PROGRESS_REPO, "p3", { "skills.pin": "v9\n" }, "stable");
    const lines = await syncCopies(port, fs, paths, 3000);
    expect(lines.join("\n")).toContain("the tag v9 does not exist");
    expect(port.copies.get(paths.skillsCopy)?.commit).toBe("s2");
  });

  it("keeps the last good copies when GitHub cannot be reached, and reports each failure", async () => {
    const fs = new FakeLaptop();
    const port = new FakeRepoPort();
    publishUpstream(port);
    await syncCopies(port, fs, paths, 1000);

    port.offline = true;
    const lines = await syncCopies(port, fs, paths, 2000);

    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((line) => line.includes("GitHub cannot be reached"))).toBe(true);
    const record = await readRecord(fs);
    expect(record.repos[PROGRESS_REPO]).toMatchObject({ commit: "p1", syncedAt: 1000 });
    expect(record.access[PROGRESS_REPO].checkedAt).toBe(1000);
  });

  it("records a repository the founder cannot see as having no access", async () => {
    const fs = new FakeLaptop();
    const port = new FakeRepoPort();
    publishUpstream(port);
    port.permissions.set(STATE_REPO, "none");
    await syncCopies(port, fs, paths, 1000);
    expect((await readRecord(fs)).access[STATE_REPO].permission).toBe("none");
  });
});

describe("what preflight reports about the copies", () => {
  it("fails when a copy has never been synced, and when access is unknown", () => {
    const report = copyReport(null, 0);
    const problems = report.failures.map((f) => f.problem).join("\n");
    expect(problems).toMatch(/progress copy has never been synced/);
    expect(problems).toMatch(/skills copy has never been synced/);
    expect(problems).toMatch(/access to theultimatebaka\/software-factory-state has not been checked/);
  });

  it("warns, without failing, on an old copy and on a failed sync", () => {
    const record = syncedRecord(0);
    record.repos[PROGRESS_REPO].failure = "GitHub cannot be reached";
    const report = copyReport(record, 4 * MARKER_CYCLE_MS);
    expect(report.failures).toEqual([]);
    expect(report.warnings.join("\n")).toMatch(/last synced 40 minutes ago/);
    expect(report.warnings.join("\n")).toMatch(/failed: GitHub cannot be reached/);
  });
});

describe("the monitor's copies", () => {
  it("syncs at most once per cycle", async () => {
    const fs = new FakeLaptop();
    const port = new FakeRepoPort();
    publishUpstream(port);
    const clock = new FakeClock();
    const copies = makeCopies(port, fs, paths, clock);

    await copies.syncIfDue();
    expect((await readRecord(fs)).access[PROGRESS_REPO].checkedAt).toBe(0);

    await clock.sleep(MARKER_CYCLE_MS / 2);
    await copies.syncIfDue();
    expect((await readRecord(fs)).access[PROGRESS_REPO].checkedAt).toBe(0);

    await clock.sleep(MARKER_CYCLE_MS / 2);
    await copies.syncIfDue();
    expect((await readRecord(fs)).access[PROGRESS_REPO].checkedAt).toBe(MARKER_CYCLE_MS);
  });

  it("reports a sync that throws, instead of raising it", async () => {
    const fs = new FakeLaptop();
    const port = new FakeRepoPort();
    publishUpstream(port);
    fs.writeFile = async () => {
      throw new Error("disk full");
    };
    const lines = await makeCopies(port, fs, paths, new FakeClock()).sync();
    expect(lines).toEqual(["the copies were not synced: disk full"]);
  });

  it("names the same factory version as package.json", () => {
    expect(FACTORY_VERSION).toBe(JSON.parse(readFileSync("package.json", "utf8")).version);
  });
});
