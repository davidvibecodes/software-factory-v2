import type { Host } from "./host.js";
import type { State } from "./state.js";

// A guard is dead when the laptop has rebooted since, or its process has gone.
export async function guardIsLive(guard: State["guard"], host: Host): Promise<boolean> {
  return !!guard && guard.bootId === (await host.bootId()) && (await host.isAlive(guard.pid));
}
