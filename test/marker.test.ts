import { describe, expect, it } from "vitest";
import { FakeStateRepo } from "../src/fake-state-repo.js";
import { describePresence, MARKER_CYCLE_MS, type Marker, MarkerPublisher, markerRef, readMarkers } from "../src/marker.js";

const TARGET = "davidvibecodes/software-factory-v2";

const marker = (founder: string, heartbeat: number, over: Partial<Marker> = {}): Marker => ({
  founder,
  target: TARGET,
  state: "idle",
  heartbeat,
  sessionStart: 0,
  weeklyUsage: 40,
  threshold: 85,
  factoryVersion: "0.1.0",
  ...over,
});

describe("presence markers", () => {
  it("names one ref per target and founder", () => {
    expect(markerRef(TARGET, "alice")).toBe("refs/factory/markers/davidvibecodes--software-factory-v2/alice");
  });

  it("publishes on the first heartbeat and moves the ref on at each heartbeat after", async () => {
    const repo = new FakeStateRepo();
    const ref = markerRef(TARGET, "alice");
    const publisher = new MarkerPublisher(repo, ref);
    expect(await publisher.heartbeat(marker("alice", 1))).toBe(true);
    const first = repo.refs.get(ref);
    expect(await publisher.heartbeat(marker("alice", 2))).toBe(true);
    expect(repo.refs.get(ref)).not.toBe(first);
    expect((await repo.readRecord<Marker>(repo.refs.get(ref)!)).heartbeat).toBe(2);
  });

  it("refuses to move the ref when another write got there first", async () => {
    const repo = new FakeStateRepo();
    const ref = markerRef(TARGET, "alice");
    const publisher = new MarkerPublisher(repo, ref);
    await publisher.heartbeat(marker("alice", 1));
    repo.refs.set(ref, "someone-else");
    expect(await publisher.heartbeat(marker("alice", 2))).toBe(false);
    expect(repo.refs.get(ref)).toBe("someone-else");
  });

  it("takes over a ref left by an earlier run of the same founder", async () => {
    const repo = new FakeStateRepo();
    const ref = markerRef(TARGET, "alice");
    const earlier = await repo.createRecord(marker("alice", 0));
    repo.refs.set(ref, earlier);
    expect(await new MarkerPublisher(repo, ref).heartbeat(marker("alice", 5))).toBe(true);
    expect(repo.refs.get(ref)).not.toBe(earlier);
  });

  it("deletes its own ref on clean exit, and leaves a ref it no longer owns", async () => {
    const repo = new FakeStateRepo();
    const ref = markerRef(TARGET, "alice");
    const publisher = new MarkerPublisher(repo, ref);
    await publisher.heartbeat(marker("alice", 1));
    await publisher.release();
    expect(repo.refs.has(ref)).toBe(false);

    await publisher.heartbeat(marker("alice", 2));
    repo.refs.set(ref, "someone-else");
    await publisher.release();
    expect(repo.refs.get(ref)).toBe("someone-else");
  });

  it("treats a marker as stale only after more than two cycles without a heartbeat", async () => {
    const repo = new FakeStateRepo();
    repo.refs.set(markerRef(TARGET, "bob"), await repo.createRecord(marker("bob", 0)));
    const edge = 2 * MARKER_CYCLE_MS;
    expect((await readMarkers(repo, TARGET, edge))[0].stale).toBe(false);
    expect((await readMarkers(repo, TARGET, edge + 1))[0].stale).toBe(true);
  });

  it("reads only the markers of its own target", async () => {
    const repo = new FakeStateRepo();
    const other = "davidvibecodes/other-project";
    repo.refs.set(markerRef(other, "carol"), await repo.createRecord(marker("carol", 0, { target: other })));
    expect(await readMarkers(repo, TARGET, 0)).toEqual([]);
  });

  it("skips a ref with an unreadable record, and never deletes it", async () => {
    const repo = new FakeStateRepo();
    const ref = markerRef(TARGET, "bob");
    repo.refs.set(ref, "not-a-record");
    expect(await readMarkers(repo, TARGET, 0)).toEqual([]);
    expect(repo.refs.has(ref)).toBe(true);
  });

  it("describes each founder for the status command, stale ones included", () => {
    const now = 3 * 60 * 60_000;
    const lines = describePresence(
      [
        { marker: marker("bob", now - 2 * 60_000, { state: "claimed", weeklyUsage: 70 }), stale: false },
        { marker: marker("alice", 0), stale: true },
        { marker: marker("carol", now - 60_000, { weeklyUsage: null }), stale: false },
      ],
      now,
    );
    expect(lines).toEqual([
      "alice: stale, last heartbeat 3h00m ago",
      "bob: claimed, weekly 70% of 85%, heartbeat 2m ago",
      "carol: idle, usage unknown, heartbeat 1m ago",
    ]);
  });
});
