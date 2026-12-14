// Presence markers (ADR 0014, spec "Presence marker"). One ref per founder and target in the state repository.
// A marker never decides a claim: it only favours a founder (favour.ts) and shows in the status command.
import type { StateRepo } from "./state-repo.js";

export const MARKER_CYCLE_MS = 10 * 60_000;
// A marker is stale once its last heartbeat is more than this many cycles old.
export const STALE_AFTER_CYCLES = 2;

export type MarkerState = "idle" | "claimed" | "merging";

export interface Marker {
  founder: string;
  target: string;
  state: MarkerState;
  heartbeat: number; // ms since the epoch
  sessionStart: number;
  weeklyUsage: number | null; // percent; null until a Claude call has reported it
  threshold: number; // percent, the founder's own limit
  factoryVersion: string;
}

export interface Snapshot {
  marker: Marker;
  stale: boolean;
}

const slug = (target: string): string => target.replace("/", "--");

export const markersPrefix = (target: string): string => `refs/factory/markers/${slug(target)}/`;
export const markerRef = (target: string, founder: string): string => `${markersPrefix(target)}${founder}`;

export function isStale(marker: Marker, now: number): boolean {
  return now - marker.heartbeat > STALE_AFTER_CYCLES * MARKER_CYCLE_MS;
}

// Publishes this laptop's marker. A founder runs one monitor per target, so only one laptop writes the ref.
export class MarkerPublisher {
  private written: string | null = null;

  constructor(
    private readonly repo: StateRepo,
    readonly ref: string,
  ) {}

  // False when the ref no longer holds what this laptop last wrote, so another write got there first.
  async heartbeat(marker: Marker): Promise<boolean> {
    const next = await this.repo.createRecord(marker);
    let ok: boolean;
    if (this.written !== null) {
      ok = await this.repo.updateRef(this.ref, this.written, next);
    } else {
      // The first write takes over a ref left by an earlier run of the same founder.
      const current = await this.repo.readRef(this.ref);
      ok =
        current === null
          ? await this.repo.createRefIfAbsent(this.ref, next)
          : await this.repo.updateRef(this.ref, current, next);
    }
    if (ok) this.written = next;
    return ok;
  }

  // Clean exit: deletes the ref only if it still holds this laptop's last write.
  async release(): Promise<void> {
    if (this.written !== null) await this.repo.deleteRefIfMatches(this.ref, this.written);
    this.written = null;
  }
}

// Reads every marker for a target. Refs that vanish during the read, or hold an unreadable record, are skipped
// and never deleted: other sessions ignore stale markers.
export async function readMarkers(repo: StateRepo, target: string, now: number): Promise<Snapshot[]> {
  const snapshots: Snapshot[] = [];
  for (const ref of await repo.listRefs(markersPrefix(target))) {
    const sha = await repo.readRef(ref);
    if (sha === null) continue;
    let marker: Marker;
    try {
      marker = await repo.readRecord<Marker>(sha);
    } catch {
      continue;
    }
    snapshots.push({ marker, stale: isStale(marker, now) });
  }
  return snapshots;
}

function durationText(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}m`;
}

// One line per founder, for the status command.
export function describePresence(snapshots: Snapshot[], now: number): string[] {
  return [...snapshots]
    .sort((a, b) => a.marker.founder.localeCompare(b.marker.founder))
    .map(({ marker, stale }) => {
      const ago = durationText(now - marker.heartbeat);
      if (stale) return `${marker.founder}: stale, last heartbeat ${ago} ago`;
      const usage =
        marker.weeklyUsage === null ? "usage unknown" : `weekly ${marker.weeklyUsage}% of ${marker.threshold}%`;
      return `${marker.founder}: ${marker.state}, ${usage}, heartbeat ${ago} ago`;
    });
}
