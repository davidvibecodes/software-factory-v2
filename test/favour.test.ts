import { describe, expect, it } from "vitest";
import { availableFounders, favouredFounder, mustWaitForFavour } from "../src/favour.js";
import { MARKER_CYCLE_MS, type Marker, type Snapshot } from "../src/marker.js";

const NOW = 10_000_000;

const snap = (founder: string, over: Partial<Marker> = {}, stale = false): Snapshot => ({
  marker: {
    founder,
    target: "davidvibecodes/software-factory-v2",
    state: "idle",
    heartbeat: NOW,
    sessionStart: 0,
    weeklyUsage: 40,
    threshold: 85,
    factoryVersion: "0.1.0",
    ...over,
  },
  stale,
});

describe("queue priority", () => {
  it("lists only fresh, idle founders under their own threshold, sorted and without repeats", () => {
    const found = availableFounders([
      snap("carol"),
      snap("alice"),
      snap("alice"),
      snap("bob", { state: "claimed" }),
      snap("dan", { weeklyUsage: 90 }),
      snap("erin", { weeklyUsage: null }),
      snap("frank"),
      snap("gus", {}, true),
    ]);
    expect(found).toEqual(["alice", "carol", "frank"]);
  });

  it("picks the same founder for an issue whatever order the markers arrive in", () => {
    const markers = [snap("alice"), snap("bob"), snap("carol")];
    expect(favouredFounder(7, markers)).toBe("bob"); // 7 % 3 = 1
    expect(favouredFounder(7, [...markers].reverse())).toBe("bob");
  });

  it("favours nobody when no founder is available, so the queue stays oldest-first", () => {
    expect(favouredFounder(7, [snap("alice", { state: "merging" })])).toBeNull();
    expect(favouredFounder(7, [])).toBeNull();
  });

  it("makes a founder who is not favoured wait one cycle from first sight, then claim freely", () => {
    expect(mustWaitForFavour("alice", "bob", NOW, NOW + MARKER_CYCLE_MS - 1)).toBe(true);
    expect(mustWaitForFavour("alice", "bob", NOW, NOW + MARKER_CYCLE_MS)).toBe(false);
  });

  it("never makes the favoured founder wait, and never makes anyone wait when nobody is favoured", () => {
    expect(mustWaitForFavour("bob", "bob", NOW, NOW)).toBe(false);
    expect(mustWaitForFavour("alice", null, NOW, NOW)).toBe(false);
  });
});
