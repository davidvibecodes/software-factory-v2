// The agent boundary: Sandcastle's no-sandbox provider driving the founder's own `claude`.
import { claudeCode, run } from "@ai-hero/sandcastle";
import { leanArgs } from "../lean-profile.js";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import type { AgentProvider, InlineComment, RunKind, RunResult } from "../agent.js";
import { logPath } from "../logs.js";
import { readRunOutput } from "../run-output.js";
import { exec, git, must } from "./exec.js";
import { checkLogPath, defaultBranch, issueTextPath, type TargetDirs } from "./workspace.js";

// Fixed here: no flag or settings file changes them.
const MODELS: Record<RunKind, { model: string; effort: "medium" | "high" }> = {
  implement: { model: "claude-sonnet-5-5", effort: "medium" },
  review: { model: "claude-sonnet-5-5", effort: "medium" },
  fix: { model: "claude-sonnet-5-5", effort: "medium" },
  conflict: { model: "claude-haiku-5-5", effort: "high" },
};

const RULES = `Rules:
- Commit your work to the current branch. Do not push, merge, or open pull requests.
- Do not use \`gh\` or change anything on GitHub.
- Do not change docs/agents/, .claude/, .agents/, .sandcastle/ or the "## Agent skills" section of CLAUDE.md or AGENTS.md.
- No one is watching, so do not wait for an answer.
When complete, output <promise>COMPLETE</promise>.`;

function prompt(kind: RunKind, issueFile: string, checkLog: string, base: string): string {
  const issue = `The issue is in the file ${issueFile}. Its Agent Brief comment is the contract where it differs from the body. Do not read the issue from GitHub.`;
  switch (kind) {
    case "implement":
      return `/implement ${issue}
Write tests only at the seams the issue names under "Seams".
If the issue is unclear or contradictory, change nothing and reply with your questions inside <needs-info></needs-info>.
${RULES}`;
    case "review":
      return `You are an expert code reviewer. ${issue}
Review the diff of this branch against ${base} (git diff ${base}...HEAD). Do not just comment: improve the branch when a concrete improvement is warranted, then explain what you changed.
1. Read the diff carefully.
2. Verify it satisfies the issue.
3. Stress-test edge cases and add tests where useful, only at the issue's seams.
4. Improve clarity, maintainability and consistency while preserving behaviour.
Read GLOSSARY.md and relevant ADRs if they exist. If the code is already clean, make no commit.
Do not call the code-review skill.
Put a short summary inside <summary></summary>, and any line comments as a JSON array of {"path","line","body"} inside <inline-comments></inline-comments>.
${RULES}`;
    case "fix":
      return `/diagnosing-bugs The project's check or CI is failing on this branch. ${issue}
The last local check output is in ${checkLog}. Make the check pass without weakening tests.
${RULES}`;
    case "conflict":
      return `A \`git merge ${base}\` has left this working copy in a conflicted state. Resolve every conflict and finish the merge. ${issue}
Read GLOSSARY.md and relevant ADRs first. For each hunk, investigate the intent of both sides with git log, keep both intents where possible, and do not invent new behaviour. Do not abort the merge. Stage everything and finish with a single commit.
Put a summary of the conflicts, how each was resolved and anything uncertain inside <summary></summary>.
${RULES}`;
  }
}

const tagged = (text: string, tag: string): string | undefined =>
  text.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))?.[1].trim() || undefined;

function resultText(lines: string[]): string {
  for (const line of [...lines].reverse()) {
    try {
      const event = JSON.parse(line);
      if (event.type === "result") return String(event.result ?? "");
    } catch {
      // not a JSON line
    }
  }
  return "";
}

function inlineComments(text: string | undefined): InlineComment[] | undefined {
  try {
    const list = JSON.parse(text ?? "[]");
    return list.filter((c: any) => c?.path && Number.isInteger(c.line) && c.body);
  } catch {
    return undefined;
  }
}

// One combined --settings value: a settings-file variable beats the process environment.
async function settingsFor(model: string, effort: string) {
  const forced = {
    CLAUDE_CODE_SUBAGENT_MODEL: model,
    CLAUDE_CODE_SUBAGENT_MODEL_FORCE: "1",
    CLAUDE_CODE_EFFORT_LEVEL: effort,
  };
  const plugins: { id: string }[] = JSON.parse(await must("claude", ["plugin", "list", "--json"]));
  const synced = plugins.map((p) => p.id).filter((id) => id.endsWith("@synced"));
  const settings = {
    env: forced,
    syncClaudeAiPlugins: false,
    syncClaudeAiSkills: false,
    enabledPlugins: Object.fromEntries(synced.map((id) => [id, false])),
  };
  return { forced, settings };
}

export function realAgent(
  dirs: TargetDirs,
  tag: string,
  options: { runMinutes: number; iterations: number; lean?: boolean },
): AgentProvider {
  return {
    run: async (issueNumber, workingCopy, kind = "implement", resume, onSession): Promise<RunResult> => {
      let announced: Promise<void> | undefined;
      const { model, effort } = MODELS[kind];
      const { forced, settings } = await settingsFor(model, effort);
      const base = `origin/${await defaultBranch(dirs.clone)}`;
      const before = await git(workingCopy, "rev-parse", "HEAD");
      const output: string[] = [];
      const signal = AbortSignal.timeout(options.runMinutes * 60_000);
      let errorExit = false;

      // The agent gets no GitHub token in its environment.
      const tokens = ["GH_TOKEN", "GITHUB_TOKEN"].map((name) => [name, process.env[name]] as const);
      for (const [name] of tokens) delete process.env[name];
      try {
        await run({
          agent: claudeCode(model, {
            effort,
            env: { ...forced, FACTORY_RUN_TAG: tag },
            extraArgs: ["--settings", JSON.stringify(settings), ...leanArgs(options.lean === true)],
          }),
          sandbox: noSandbox(),
          cwd: workingCopy,
          branchStrategy: { type: "head" },
          prompt: prompt(kind, issueTextPath(dirs, issueNumber), checkLogPath(dirs, issueNumber), base),
          resumeSession: resume,
          maxIterations: resume ? 1 : options.iterations,
          idleTimeoutSeconds: options.runMinutes * 60,
          signal,
          logging: {
            type: "file",
            path: logPath(dirs.logs, issueNumber, `${kind}-${Date.now()}.log`),
            onAgentStreamEvent: (event) => {
              if (event.type !== "raw") return;
              output.push(event.line);
              const sessionId = readRunOutput([event.line]).sessionId;
              if (sessionId && onSession) announced ??= onSession(sessionId);
            },
          },
        });
      } catch {
        errorExit = true; // what happened is read from the raw output and the log
      } finally {
        for (const [name, value] of tokens) if (value !== undefined) process.env[name] = value;
      }

      await announced;
      const counted = await exec("git", ["rev-list", "--count", "--no-merges", `${before}..HEAD`, `^${base}`], { cwd: workingCopy });
      const text = resultText(output);
      return {
        output,
        commits: Number(counted.stdout.trim()) || 0,
        timedOut: signal.aborted,
        errorExit,
        needsInfo: kind === "implement" ? tagged(text, "needs-info") : undefined,
        summary: kind === "review" || kind === "conflict" ? tagged(text, "summary") : undefined,
        inline: kind === "review" ? inlineComments(tagged(text, "inline-comments")) : undefined,
      };
    },
  };
}
