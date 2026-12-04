// Reads a run's raw stream-json output. Sandcastle's own success result is not trusted.

export interface RunOutput {
  finished: boolean; // Claude's final result event is present and is not an error
  sessionId: string | undefined;
  usageLimit: boolean;
  weeklyUse: number | undefined; // 0 to 1
  windows: Record<string, number>; // each usage window's use, 0 to 1
  tokens: number | undefined;
}

export function readRunOutput(lines: string[]): RunOutput {
  const out: RunOutput = { finished: false, sessionId: undefined, usageLimit: false, weeklyUse: undefined, windows: {}, tokens: undefined };
  for (const line of lines) {
    let event: any;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof event?.session_id === "string") out.sessionId = event.session_id;
    if (event?.type === "result") {
      if (!event.is_error) out.finished = true;
      if (event.usage) {
        out.tokens = Object.entries(event.usage)
          .filter(([name, n]) => name.endsWith("_tokens") && typeof n === "number")
          .reduce((sum, [, n]) => sum + (n as number), 0);
      }
    }
    if (event?.type === "rate_limit_event") {
      const info = event.rate_limit_info ?? {};
      if (info.status === "rejected") out.usageLimit = true;
      for (const [name, window] of Object.entries<any>(info.unifiedWindows ?? {})) {
        if (typeof window?.utilization !== "number") continue;
        out.windows[name] = window.utilization;
        if (name.startsWith("seven_day")) out.weeklyUse = Math.max(out.weeklyUse ?? 0, window.utilization);
      }
    }
  }
  return out;
}
