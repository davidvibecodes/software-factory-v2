// Must be installed before any sandbox is created, so that it runs ahead of Sandcastle's own handlers.

const SIGNALS = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 } as const;

export function installSignalHandlers(
  proc: { on(event: string, listener: () => void): unknown },
  releaseSync: () => void, // must finish before it returns
  exit: (code: number) => void,
): void {
  let stopping = false;
  for (const [signal, code] of Object.entries(SIGNALS)) {
    proc.on(signal, () => {
      if (stopping) return;
      stopping = true;
      try {
        releaseSync();
      } catch {
        // The next session on this laptop recovers what could not be released.
      }
      exit(code);
    });
  }
}
