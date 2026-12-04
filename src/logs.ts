import { appendFileSync, chmodSync, mkdirSync, readdirSync, rmdirSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";

// Logs are not redacted, so only the founder's user may read them.

export const LOG_DAYS = 30;

// Everything created after this, including working copies, is owner-only.
export function restrictPermissions(): void {
  process.umask(0o077);
}

export function logPath(root: string, issueNumber: number, name: string): string {
  const dir = join(root, `issue-${issueNumber}`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(root, 0o700);
  chmodSync(dir, 0o700);
  return join(dir, name);
}

export function writeLog(root: string, issueNumber: number, name: string, text: string): string {
  const path = logPath(root, issueNumber, name);
  appendFileSync(path, text, { mode: 0o600 });
  chmodSync(path, 0o600);
  return path;
}

export function deleteOldLogs(root: string, now: number, days = LOG_DAYS): void {
  let entries;
  try {
    entries = readdirSync(root, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  for (const entry of entries) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) {
      deleteOldLogs(path, now, days);
      if (!readdirSync(path).length) rmdirSync(path);
    } else if (statSync(path).mtimeMs < now - days * 86_400_000) {
      unlinkSync(path);
    }
  }
}
