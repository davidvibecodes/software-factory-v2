import type { Clock } from "./clock.js";

// Time moves only when something sleeps or a test advances it. Interval callbacks fire as time passes.
export class FakeClock implements Clock {
  private time = 0;
  private readonly timers = new Set<{ next: number; ms: number; fn: () => Promise<void> }>();

  now(): number {
    return this.time;
  }

  async sleep(ms: number): Promise<void> {
    const end = this.time + ms;
    for (;;) {
      const due = [...this.timers].filter((t) => t.next <= end).sort((a, b) => a.next - b.next)[0];
      if (!due) break;
      this.time = due.next;
      due.next += due.ms;
      await due.fn();
    }
    this.time = end;
  }

  every(ms: number, fn: () => Promise<void>): () => void {
    const timer = { next: this.time + ms, ms, fn };
    this.timers.add(timer);
    return () => void this.timers.delete(timer);
  }

  // Jump forward without firing timers, as when a laptop sleeps.
  jump(ms: number): void {
    this.time += ms;
    for (const t of this.timers) t.next = this.time + t.ms;
  }
}
