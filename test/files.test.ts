import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { writeFactoryGitConfig } from "../src/git-config.js";
import { deleteOldLogs, restrictPermissions, writeLog } from "../src/logs.js";

const DAY = 86_400_000;
let dir: string;
let umask: number;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "factory-"));
  umask = process.umask(0o022);
});
afterEach(() => {
  process.umask(umask);
  rmSync(dir, { recursive: true, force: true });
});
const mode = (path: string) => statSync(path).mode & 0o777;

describe("run logs", () => {
  it("creates per-issue logs readable only by the owner", () => {
    const path = writeLog(join(dir, "logs"), 3, "implement.raw", "line\n");
    writeLog(join(dir, "logs"), 3, "implement.raw", "more\n");
    expect(readFileSync(path, "utf8")).toBe("line\nmore\n");
    expect(mode(path)).toBe(0o600);
    expect(mode(join(dir, "logs", "issue-3"))).toBe(0o700);
    expect(mode(join(dir, "logs"))).toBe(0o700);
  });

  it("makes everything created afterwards, such as saved work, owner-only", () => {
    restrictPermissions();
    writeFileSync(join(dir, "saved"), "x");
    expect(mode(join(dir, "saved"))).toBe(0o600);
  });

  it("deletes only logs older than thirty days", () => {
    const logs = join(dir, "logs");
    const old = writeLog(logs, 1, "a", "x");
    const recent = writeLog(logs, 2, "b", "x");
    const now = Date.now();
    utimesSync(old, new Date(now - 31 * DAY), new Date(now - 31 * DAY));
    deleteOldLogs(logs, now);
    expect(existsSync(join(logs, "issue-1"))).toBe(false);
    expect(existsSync(recent)).toBe(true);
    deleteOldLogs(join(dir, "absent"), now);
  });
});

describe("factory git config", () => {
  it("includes the founder's config and takes the writes, leaving theirs alone", () => {
    const founders = join(dir, "founder.gitconfig");
    writeFileSync(founders, "[user]\n\tname = Founder\n");
    const env = writeFactoryGitConfig(join(dir, "factory.gitconfig"), [founders]);
    const git = (...args: string[]) =>
      execFileSync("git", ["config", "--global", ...args], { env: { ...process.env, ...env }, cwd: dir }).toString().trim();
    git("safe.directory", "/somewhere");
    expect(git("--includes", "user.name")).toBe("Founder");
    expect(readFileSync(founders, "utf8")).toBe("[user]\n\tname = Founder\n");
    expect(mode(env.GIT_CONFIG_GLOBAL)).toBe(0o600);
  });
});
