import { describe, expect, it } from "vitest";
import { MARKER_CYCLE_MS } from "../src/marker.js";
import { preflight } from "../src/preflight.js";
import { DESIGN_REPO, PROGRESS_REPO, STATE_REPO, type SyncRecord } from "../src/repo-sync.js";
import { paths, ready } from "./onboarding-harness.js";

type World = ReturnType<typeof ready>;
const check = async (change: (w: World) => void = () => {}) => {
  const w = ready();
  change(w);
  return { ...w, result: await preflight(w.fs, w.probes, paths, w.target) };
};
// Changes the sync record that the laptop left behind.
const editRecord = (w: World, change: (record: SyncRecord) => void) => {
  const record = JSON.parse(w.fs.files.get(paths.syncRecord)!) as SyncRecord;
  change(record);
  w.fs.files.set(paths.syncRecord, JSON.stringify(record));
};

describe("preflight", () => {
  it("passes a ready laptop and target, writing nothing to GitHub, and reports the weekly use", async () => {
    const { result, target } = await check();
    expect(result).toEqual({ failures: [], warnings: [], weeklyUse: 0.2 });
    expect(target.created).toEqual([]);
    expect(target.ran).toEqual([{ setup: "npm ci", check: "npm test" }]);
  });

  it("works without a target", async () => {
    const w = ready();
    expect((await preflight(w.fs, w.probes, paths)).failures).toEqual([]);
  });

  it.each<[string, (w: World) => void, RegExp]>([
    ["not WSL", (w) => (w.probes.wsl = false), /WSL/],
    ["root", (w) => (w.probes.root = true), /root/],
    ["an old tool", (w) => (w.probes.versions.gh = "2.45.9"), /gh 2\.46\.0/],
    ["a missing tool", (w) => delete w.probes.versions.git, /git/],
    ["no git email", (w) => delete w.probes.git["user.email"], /user\.email/],
    ["gh signed out", (w) => (w.probes.gh = null), /gh auth/],
    ["claude signed out", (w) => (w.probes.claude = false), /claude/],
    ["an API key", (w) => (w.probes.env.ANTHROPIC_API_KEY = "k"), /ANTHROPIC_API_KEY/],
    ["factory dirty", (w) => (w.probes.repo.dirty = true), /local changes/],
    ["a copy never synced", (w) => w.fs.files.delete(paths.syncRecord), /never been synced/],
    ["no access record for the design repo", (w) => editRecord(w, (r) => delete r.access[DESIGN_REPO]), /design/],
    ["no write access to the state repo", (w) => editRecord(w, (r) => (r.access[STATE_REPO].permission = "read")), /write access to theultimatebaka\/software-factory-state/],
    ["no write access to the progress repo", (w) => editRecord(w, (r) => (r.access[PROGRESS_REPO].permission = "none")), /write access to davidvibecodes\/software-factory-v2/],
    ["a missing skill link", (w) => w.fs.links.delete("/home/f/.claude/skills/tdd"), /tdd/],
    ["a link elsewhere", (w) => w.fs.links.set("/home/f/.claude/skills/tdd", "/other"), /tdd/],
    ["a skill plugin", (w) => (w.probes.pluginList = [{ id: "superpowers@synced", enabled: true }]), /superpowers/],
    ["a personal skill", (w) => w.fs.dirs.add("/home/f/.claude/skills/mine"), /mine/],
    ["synced skills", (w) => w.fs.dirs.add("/home/f/.claude/skills/synced/.bucket-1/pdf"), /claude\.ai skills/],
    ["no write access", (w) => (w.target.permission = "triage"), /write access/],
    ["issues off", (w) => (w.target.issuesEnabled = false), /[Ii]ssues/],
    ["no squash", (w) => (w.target.squashAllowed = false), /[Ss]quash/],
    ["no approval rule", (w) => (w.target.requiresApproval = false), /approval rule/],
    ["a missing label", (w) => (w.target.labels = w.target.labels.filter((l) => l !== "agent:blocked")), /agent:blocked/],
    ["a missing agent doc", (w) => delete w.target.files["docs/agents/domain.md"], /domain\.md/],
    ["no Agent skills section", (w) => (w.target.files["CLAUDE.md"] = "hi"), /Agent skills/],
    ["no check block", (w) => (w.target.files["docs/agents/commands.md"] = "## Setup\n```bash\nx\n```"), /Check/],
    ["a missing untracked file", (w) => w.fs.files.clear(), /\.env\.test/],
    ["an untracked file git would see", (w) => (w.target.ignored = false), /ignored/],
    ["a red default branch", (w) => (w.target.result = "red"), /default branch/],
  ])("stops on %s and says how to fix it", async (_name, change, expected) => {
    const { result, target } = await check(change);
    expect(result.failures.map((f) => `${f.problem} ${f.fix}`).join("\n")).toMatch(expected);
    expect(result.failures.every((f) => f.fix.length > 0)).toBe(true);
    expect(target.created).toEqual([]);
  });

  it("ignores Claude's built-in plugins and disabled ones", async () => {
    const { result } = await check((w) => {
      w.probes.pluginList = [{ id: "cc-plugin-privacy@builtin", enabled: true }, { id: "x@market", enabled: false }];
    });
    expect(result.failures).toEqual([]);
  });

  it("warns, and does not stop, when the last sync is more than three cycles old", async () => {
    const w = ready(Date.now() - 4 * MARKER_CYCLE_MS);
    const result = await preflight(w.fs, w.probes, paths, w.target);
    expect(result.failures).toEqual([]);
    expect(result.warnings.join("\n")).toMatch(/last synced \d+ minutes ago/);
  });

  it("warns with the reason when the last sync failed, keeping the last good copy in use", async () => {
    const w = ready();
    editRecord(w, (r) => (r.repos[PROGRESS_REPO].failure = "the tag stable does not exist"));
    const result = await preflight(w.fs, w.probes, paths, w.target);
    expect(result.failures).toEqual([]);
    expect(result.warnings.join("\n")).toMatch(/the tag stable does not exist/);
  });

  it("warns, without stopping, on model variables and an effort cap", async () => {
    const { result } = await check((w) => {
      w.probes.env.ANTHROPIC_MODEL = "x";
      w.fs.files.set("/home/f/.claude/settings.json", '{"maxEffortLevel":"low"}');
    });
    expect(result.failures).toEqual([]);
    expect(result.warnings.join("\n")).toMatch(/ANTHROPIC_MODEL/);
    expect(result.warnings).toHaveLength(2);
  });
});
