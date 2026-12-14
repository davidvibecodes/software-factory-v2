import { describe, expect, it } from "vitest";
import { onboard } from "../src/onboard.js";
import { paths, ready, SKILLS } from "./onboarding-harness.js";

const settings = "/home/f/.claude/settings.json";

async function run(change: (w: ReturnType<typeof ready>) => void = () => {}, answer = "yes", withTarget = true) {
  const w = ready();
  w.fs.links.clear();
  w.probes.pluginList = [{ id: "design@synced", enabled: true }];
  change(w);
  const out: string[] = [];
  const io = { print: (s: string) => void out.push(s), ask: async () => answer };
  await onboard(w.fs, w.probes, paths, io, withTarget ? w.target : undefined);
  return { ...w, out: out.join("\n") };
}

describe("onboard", () => {
  it("links the skills, creates the project folder, clone and machine file", async () => {
    const { fs, target } = await run((w) => w.fs.files.set("/factory/.env.example", "# defaults\n"));
    for (const name of SKILLS) {
      expect(fs.links.get(`/home/f/.claude/skills/${name}`)).toBe(`${paths.skillsCopy}/skills/engineering/${name}`);
    }
    expect(fs.dirs.has(`${paths.targetDir}/untracked`)).toBe(true);
    expect(fs.files.get("/home/f/.software-factory/.env")).toBe("# defaults\n");
    expect(target.cloned).toBe(true);
  });

  it("never overwrites a founder's own files, and says what is in the way", async () => {
    const { fs, out } = await run((w) => {
      w.fs.dirs.add("/home/f/.claude/skills/tdd");
      w.fs.files.set("/home/f/.software-factory/.env", "MINE=1");
      w.fs.files.set("/factory/.env.example", "other");
    });
    expect(fs.links.has("/home/f/.claude/skills/tdd")).toBe(false);
    expect(fs.files.get("/home/f/.software-factory/.env")).toBe("MINE=1");
    expect(out).toMatch(/tdd.*already/);
  });

  it("shows the settings change and writes it only after a typed yes, keeping other settings", async () => {
    const own = (w: ReturnType<typeof ready>) => w.fs.files.set(settings, '{"theme":"dark","enabledPlugins":{"a@m":false}}');
    const declined = await run(own, "y");
    expect(declined.out).toContain('"design@synced": false');
    expect(declined.fs.files.get(settings)).toBe('{"theme":"dark","enabledPlugins":{"a@m":false}}');
    const accepted = await run(own, "yes");
    expect(JSON.parse(accepted.fs.files.get(settings)!)).toEqual({
      theme: "dark",
      syncClaudeAiPlugins: false,
      syncClaudeAiSkills: false,
      enabledPlugins: { "a@m": false, "design@synced": false },
    });
  });

  it("leaves a settings file it cannot read as it is", async () => {
    const { fs, out } = await run((w) => w.fs.files.set(settings, "{broken"));
    expect(fs.files.get(settings)).toBe("{broken");
    expect(out).toMatch(/not valid JSON/);
  });

  it("creates only the missing labels, once the agent docs exist", async () => {
    const { target } = await run((w) => (w.target.labels = ["ready-for-agent", "bug"]));
    expect(target.created).toHaveLength(8); // four triage labels missing (ready-for-agent exists), plus the four agent labels
    expect(target.created).not.toContain("ready-for-agent");
  });

  it("reports missing agent docs and creates no labels", async () => {
    const { target, out } = await run((w) => {
      w.target.labels = [];
      delete w.target.files["docs/agents/commands.md"];
    });
    expect(target.created).toEqual([]);
    expect(out).toContain("docs/agents/commands.md");
  });

  it("uses the label names the target's triage doc gives", async () => {
    const { target } = await run((w) => {
      w.target.files["docs/agents/triage.md"] = w.target.files["docs/agents/triage.md"].replace(
        "| `needs-info` | `needs-info` |", "| `needs-info` | `question` |");
      w.target.labels = [];
    });
    expect(target.created).toContain("question");
    expect(target.created).not.toContain("needs-info");
  });
});
