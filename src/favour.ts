// Queue priority (spec, Queue priority). Pure: every laptop computes the same answer from the same snapshot.
import { MARKER_CYCLE_MS, type Snapshot } from "./marker.js";

// A founder is available when their marker is fresh, idle and under their own threshold. A founder whose
// usage is not yet known is not favoured, because the threshold cannot be shown to hold.
export function availableFounders(snapshots: Snapshot[]): string[] {
  const founders = snapshots
    .filter(
      ({ marker, stale }) =>
        !stale &&
        marker.state === "idle" &&
        marker.weeklyUsage !== null &&
        marker.weeklyUsage < marker.threshold,
    )
    .map(({ marker }) => marker.founder);
  return [...new Set(founders)].sort();
}

// The founder favoured for an issue, or null when nobody is available (the queue stays oldest-first).
export function favouredFounder(issueNumber: number, snapshots: Snapshot[]): string | null {
  const founders = availableFounders(snapshots);
  if (founders.length === 0) return null;
  return founders[issueNumber % founders.length];
}

// A founder who is not favoured waits one monitor cycle from when they first saw the issue, then claims it freely.
// The claim ref still decides, so the wait only gives the favoured founder the first chance.
export function mustWaitForFavour(self: string, favoured: string | null, firstSeen: number, now: number): boolean {
  return favoured !== null && favoured !== self && now - firstSeen < MARKER_CYCLE_MS;
}
