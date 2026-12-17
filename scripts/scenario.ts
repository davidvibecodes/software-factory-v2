// Real-agent scenarios 1, 3 and 4, run by hand: npm run scenario -- <1|3|4>
// They create GitHub repositories under your account and use your Claude usage window.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { fileState, processes } from "../src/real/laptop.js";
import { findLeftovers, passed, renderScenarioReport, type Claim } from "./scenario-checks.js";

const factory = fileURLToPath(new URL("../bin/factory", import.meta.url));
const base = join(homedir(), ".software-factory-scenarios");
const POLL_MS = 3_000;

type Kind = "node" | "python";
interface Target {
  repo: string; // owner/name
  path: string; // the checkout that identifies it to the factory
  kind: Kind;
}

const run = (command: string, args: string[], cwd?: string): string =>
  execFileSync(command, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
const gh = (...args: string[]): string => run("gh", args);
const json = <T>(...args: string[]): T => JSON.parse(gh(...args)) as T;

async function ask(question: string): Promise<string> {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await terminal.question(question)).trim();
  } finally {
    terminal.close();
  }
}

// ---- Throwaway targets

const FILES: Record<Kind, Record<string, string>> = {
  node: {
    "package.json": '{ "name": "throwaway", "private": true, "type": "module", "scripts": { "test": "node --test" } }\n',
    "calc.js": "export const add = (a, b) => a + b;\n",
    "calc.test.js":
      'import test from "node:test";\nimport assert from "node:assert";\nimport { add } from "./calc.js";\ntest("add", () => assert.equal(add(2, 2), 4));\n',
  },
  python: {
    ".gitignore": "__pycache__/\n",
    "calc.py": "def add(a, b):\n    return a + b\n",
    "test_calc.py":
      "import unittest\nfrom calc import add\n\n\nclass AddTest(unittest.TestCase):\n    def test_add(self):\n        self.assertEqual(add(2, 2), 4)\n",
  },
};
const CHECK: Record<Kind, string> = { node: "npm test", python: "python3 -m unittest" };
const SETUP: Record<Kind, string> = { node: "node --version", python: "python3 --version" };

function targetFiles(kind: Kind): Record<string, string> {
  const doc = (title: string, text: string) => `# ${title}\n\n${text}\n`;
  return {
    ...FILES[kind],
    "README.md": "# Throwaway\n\nGreeting: hello\n",
    "CLAUDE.md": "# Throwaway\n\n## Agent skills\n\nSee `docs/agents/`.\n",
    "docs/agents/issue-tracker.md": doc("Issue tracker", "GitHub issues in this repository."),
    "docs/agents/triage.md": doc("Triage", "Use the default label names."),
    "docs/agents/domain.md": doc("Domain", "A tiny calculator."),
    "docs/agents/commands.md": `## Setup\n\n\`\`\`bash\n${SETUP[kind]}\n\`\`\`\n\n## Check\n\n\`\`\`bash\n${CHECK[kind]}\n\`\`\`\n`,
    ".github/workflows/ci.yml": `on: [push, pull_request]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: ${CHECK[kind]}\n`,
  };
}

async function createTarget(owner: string, kind: Kind): Promise<Target> {
  const name = `factory-throwaway-${kind}-${Date.now()}`;
  const repo = `${owner}/${name}`;
  const path = join(base, name);
  for (const [file, text] of Object.entries(targetFiles(kind))) {
    mkdirSync(dirname(join(path, file)), { recursive: true });
    writeFileSync(join(path, file), text);
  }
  run("git", ["init", "--quiet", "-b", "main"], path);
  run("git", ["add", "."], path);
  run("git", ["commit", "--quiet", "-m", "Throwaway target"], path);
  // Public, because branch rules need a paid plan for private repositories.
  gh("repo", "create", repo, "--public", "--source", path, "--remote", "origin", "--push");

  // Onboarding is interactive, and creates the labels.
  spawnSync(factory, ["onboard", path], { stdio: "inherit" });

  // The rule the README asks for: one approval, and the CI check. Admins are not enforced, so the scenario can still push
  // its own commits to main; the factory itself refuses to merge without an approval.
  execFileSync("gh", ["api", "-X", "PUT", `repos/${repo}/branches/main/protection`, "--input", "-"], {
    input: JSON.stringify({
      required_status_checks: { strict: false, contexts: ["test"] },
      enforce_admins: false,
      required_pull_request_reviews: { required_approving_review_count: 1 },
      restrictions: null,
    }),
    stdio: ["pipe", "ignore", "inherit"],
  });
  const checked = spawnSync(factory, ["preflight", path], { stdio: "inherit" });
  if (checked.status !== 0) throw new Error(`preflight failed for ${repo}`);
  return { repo, path, kind };
}

// ---- Issues and what happened to them

function createIssue(t: Target, title: string, what: string, options: { blockedBy?: number; noSeams?: boolean; seams?: string } = {}): number {
  const body = [
    `## What to build\n\n${what}`,
    "## Acceptance criteria\n\n- [ ] Done as described and the check passes",
    options.noSeams ? "" : `## Seams\n\n${options.seams ?? "none: no test is wanted"}`,
    options.blockedBy ? `## Blocked by\n\n- #${options.blockedBy}` : "",
  ].join("\n\n");
  const url = gh("issue", "create", "-R", t.repo, "--title", title, "--body", body);
  const number = Number(url.split("/").at(-1));
  gh("issue", "comment", String(number), "-R", t.repo, "--body", `Agent Brief\n\n${what}`);
  // Labelled last, so that a watching session never sees it without its brief.
  gh("issue", "edit", String(number), "-R", t.repo, "--add-label", "ready-for-agent");
  return number;
}

const SOURCE: Record<Kind, string> = { node: "calc.js", python: "calc.py" };
const TESTS: Record<Kind, string> = { node: "calc.test.js", python: "test_calc.py" };

// An issue that asks for a test must name its seam, or the agent rightly asks which is meant.
function createFunctionIssue(t: Target, title: string, name: string, does: string, blockedBy?: number): number {
  return createIssue(t, title, `Add a function \`${name}\` to \`${SOURCE[t.kind]}\` that ${does}, with a test.`, {
    blockedBy,
    seams: `\`${name}\` as exported by \`${SOURCE[t.kind]}\`, tested from \`${TESTS[t.kind]}\``,
  });
}

interface Seen {
  state: string;
  closedAt: string | null;
  labels: { name: string }[];
}
const issue = (t: Target, n: number): Seen =>
  json<Seen>("issue", "view", String(n), "-R", t.repo, "--json", "state,closedAt,labels");
const hasLabel = (t: Target, n: number, label: string): boolean => issue(t, n).labels.some((l) => l.name === label);
const closed = (t: Target, n: number): boolean => issue(t, n).state === "CLOSED";
const factoryRefs = (t: Target): string[] =>
  json<{ ref: string }[]>("api", `repos/${t.repo}/git/matching-refs/factory/`).map((r) => r.ref);
const claimed = (t: Target, n: number): boolean => factoryRefs(t).includes(`refs/factory/claims/${n}`);

function pushToMain(t: Target, file: string, text: string): void {
  const endpoint = `repos/${t.repo}/contents/${file}`;
  const sha = gh("api", endpoint, "-q", ".sha");
  gh("api", "-X", "PUT", endpoint, "-f", `message=Change ${file}`, "-f", `sha=${sha}`, "-f", `content=${Buffer.from(text).toString("base64")}`);
}

// Breaks main in a file of its own, so that it cannot become a merge conflict instead.
const BROKEN = "broken.test.js";
function breakMain(t: Target): void {
  const text = 'import test from "node:test";\ntest("broken", () => { throw new Error("broken"); });\n';
  gh("api", "-X", "PUT", `repos/${t.repo}/contents/${BROKEN}`, "-f", "message=Break main", "-f", `content=${Buffer.from(text).toString("base64")}`);
}
function mendMain(t: Target): void {
  const endpoint = `repos/${t.repo}/contents/${BROKEN}`;
  gh("api", "-X", "DELETE", endpoint, "-f", "message=Mend main", "-f", `sha=${gh("api", endpoint, "-q", ".sha")}`);
}

const judge = (claim: string, ok: boolean, note?: string): Claim => ({ claim, verdict: ok ? "VERIFIED" : "FAILED", note: ok ? undefined : note });
const unverifiable = (claim: string, note: string): Claim => ({ claim, verdict: "UNVERIFIABLE", note });

async function leftovers(t: Target): Promise<string[]> {
  const root = join(homedir(), ".software-factory", ...t.repo.split("/"));
  const work = join(root, "work");
  const { issues } = await fileState(join(root, "state.json")).read();
  return findLeftovers({
    processes: (await processes.list()).filter((p) => p.tag === t.repo).map((p) => p.pid),
    refs: factoryRefs(t),
    labelled: json<{ number: number; labels: { name: string }[] }[]>(
      "issue", "list", "-R", t.repo, "--state", "all", "--limit", "100", "--json", "number,labels",
    ).map((i) => ({ issue: i.number, labels: i.labels.map((l) => l.name) })),
    workingCopies: existsSync(work) ? readdirSync(work) : [],
    saved: Object.entries(issues).filter(([, r]) => r.progress?.started).map(([n]) => Number(n)),
  });
}

async function nothingLeft(t: Target, when: string): Promise<Claim> {
  const left = await leftovers(t);
  return judge(`${t.repo}: nothing left ${when}`, left.length === 0, left.join("; "));
}

// ---- The factory as a child process

function startFactory(t: Target) {
  let output = "";
  const child = spawn(factory, ["run", t.path], { stdio: ["ignore", "pipe", "pipe"], detached: true });
  for (const stream of [child.stdout!, child.stderr!]) {
    stream.on("data", (data: Buffer) => {
      output += data;
      process.stdout.write(data);
    });
  }
  let ended = false;
  // Not "close" alone: processes a killed runner leaves behind keep its output pipes open.
  const closedOutput = new Promise<void>((resolve) => child.on("close", () => resolve()));
  const done = new Promise<void>((resolve) =>
    child.on("exit", async () => {
      await Promise.race([closedOutput, sleep(2_000, undefined, { ref: false })]);
      child.stdout!.destroy();
      child.stderr!.destroy();
      ended = true;
      resolve();
    }),
  );
  return {
    pid: child.pid!,
    done,
    output: () => output,
    // False when the session ends before the moment comes.
    until: async (ready: () => boolean): Promise<boolean> => {
      while (!ready()) {
        if (ended) return false;
        await sleep(POLL_MS);
      }
      return true;
    },
  };
}

async function drain(t: Target): Promise<string> {
  const session = startFactory(t);
  await session.done;
  return session.output();
}

// ---- Scenarios

async function drainScenario(owner: string, targets: Target[]): Promise<Claim[]> {
  const claims: Claim[] = [];
  for (const kind of ["node", "python"] as const) {
    const t = await createTarget(owner, kind);
    targets.push(t);
    const first = createFunctionIssue(t, "Add subtract", "subtract", "returns a minus b");
    const second = createFunctionIssue(t, "Add negate", "negate", "returns subtract(0, a)", first);
    const third = createFunctionIssue(t, "Add double negate", "keep", "returns negate(negate(a))", second);
    const alone = createFunctionIssue(t, "Add multiply", "multiply", "returns a times b");
    await drain(t);
    for (const n of [first, second, third, alone]) {
      claims.push(judge(`${t.repo}: #${n} is merged and closed`, closed(t, n), issue(t, n).labels.map((l) => l.name).join(", ")));
    }
    const times = [first, second, third].map((n) => issue(t, n).closedAt);
    const order = `${t.repo}: the blocked chain closes in order`;
    claims.push(
      times.every((x) => x !== null)
        ? judge(order, times[0]! < times[1]! && times[1]! < times[2]!, times.join(", "))
        : unverifiable(order, "not every issue in the chain closed"),
    );
    claims.push(await nothingLeft(t, "after the drain"));
  }
  return claims;
}

async function failureScenario(owner: string, targets: Target[]): Promise<Claim[]> {
  const t = await createTarget(owner, "node");
  targets.push(t);
  const claims: Claim[] = [];

  const vague = createIssue(t, "No seams", "Add something.", { noSeams: true });
  // Passes the local check and fails only CI, which no change to the code can turn green.
  const doomed = createFunctionIssue(t, "Add divide", "divide", "returns a divided by b");
  const branch = `factory/${owner}/issue-${doomed}`;
  pushToMain(
    t,
    ".github/workflows/ci.yml",
    `${targetFiles("node")[".github/workflows/ci.yml"]}      - run: test "\${{ github.head_ref || github.ref_name }}" != "${branch}"\n`,
  );
  await drain(t);
  claims.push(judge("an issue without seams goes to needs-info", hasLabel(t, vague, "needs-info")));
  const human = "work that cannot pass goes to ready-for-human";
  claims.push(
    hasLabel(t, doomed, "needs-info")
      ? unverifiable(human, "the agent asked for information instead")
      : judge(human, hasLabel(t, doomed, "ready-for-human") && !closed(t, doomed)),
  );

  const clash = createIssue(t, "Change greeting", "In README.md, change the line `Greeting: hello` to `Greeting: howdy`.");
  let session = startFactory(t);
  const conflict = "a merge conflict is resolved or handed to a human";
  if (await running(session, clash)) {
    pushToMain(t, "README.md", "# Throwaway\n\nGreeting: good day\n");
    await session.done;
    const handled = closed(t, clash) || hasLabel(t, clash, "ready-for-human");
    const ran = session.output().includes(`#${clash}: conflict run`);
    claims.push(ran ? judge(conflict, handled) : unverifiable(conflict, "no conflict run happened"));
  } else claims.push(unverifiable(conflict, "the session ended before an agent started"));

  const waiting = createFunctionIssue(t, "Add modulo", "modulo", "returns a % b");
  const red = "a red default branch releases the issue and stops the session";
  session = startFactory(t);
  if (await running(session, waiting)) {
    breakMain(t);
    await session.done;
    const stoppedRed =
      session.output().includes("the default branch is red") && !claimed(t, waiting) && hasLabel(t, waiting, "ready-for-agent");
    claims.push(judge(red, stoppedRed, "see the session output"));
    mendMain(t);
    const later = "the released issue merges once the default branch is green";
    if (stoppedRed) {
      await drain(t);
      claims.push(judge(later, closed(t, waiting)));
    } else claims.push(unverifiable(later, "the issue was never released"));
  } else claims.push(unverifiable(red, "the session ended before an agent started"));

  claims.push(await nothingLeft(t, "after the failure paths"));
  return claims;
}

// Waits until an agent is working on the issue, so that there is something to interrupt. A session that
// resumes saved work starts at the review run, so either phase counts; once the issue has merged, nothing is left to interrupt.
const running = (session: ReturnType<typeof startFactory>, n: number) =>
  session.until(() => {
    const output = session.output();
    return (output.includes(`#${n}: implement run`) || output.includes(`#${n}: review run`)) && !output.includes(`#${n}: merged`);
  });

const released = (t: Target, n: number): boolean => !claimed(t, n) && hasLabel(t, n, "ready-for-agent");

// Waits, within the release's own time limit, until the claim is gone and the session has let go.
async function settled(t: Target, n: number): Promise<void> {
  const state = fileState(join(homedir(), ".software-factory", ...t.repo.split("/"), "state.json"));
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline && !(released(t, n) && !(await state.read()).guard)) await sleep(POLL_MS);
}

async function interruptionScenario(owner: string, targets: Target[]): Promise<Claim[]> {
  const t = await createTarget(owner, "node");
  targets.push(t);
  const claims: Claim[] = [];
  const stopped = async (what: string, n: number): Promise<void> => {
    // A release on a signal outlives the terminal and takes several GitHub calls.
    await settled(t, n);
    claims.push(judge(`${what} releases the claim`, released(t, n)));
    const alive = (await processes.list()).filter((p) => p.tag === t.repo).map((p) => p.pid);
    claims.push(judge(`${what} leaves nothing running`, alive.length === 0, `processes ${alive.join(", ")}`));
  };

  const first = createFunctionIssue(t, "Add power", "power", "returns a to the power of b");

  let session = startFactory(t);
  if (await running(session, first)) {
    process.kill(-session.pid, "SIGINT"); // the whole group, as a terminal does
    await session.done;
    await stopped("Ctrl+C", first);
  } else claims.push(unverifiable("Ctrl+C releases the claim", "the session ended first"));

  console.log(`\nOpen a second terminal and run:\n\n  ${factory} run ${t.path}\n`);
  await ask(`When it prints "#${first}: implement run", close that terminal window, then press Enter here. `);
  if (closed(t, first)) claims.push(unverifiable("a closed terminal releases the claim", "the issue had already merged"));
  else await stopped("a closed terminal", first);

  // A dead session counts against an issue (the third hands it over), so each issue is killed once.
  session = startFactory(t);
  if (await running(session, first)) {
    process.kill(session.pid, "SIGKILL");
    await session.done;
    claims.push(judge("a killed runner leaves its claim for recovery", claimed(t, first)));
    await drain(t);
    claims.push(judge("the next session recovers, resumes and merges", closed(t, first)));
  } else claims.push(unverifiable("a killed runner leaves its claim for recovery", "the session ended first"));

  const second = createFunctionIssue(t, "Add maximum", "maximum", "returns the larger of a and b");
  session = startFactory(t);
  const release = "factory release frees a dead session's claim";
  if (await running(session, second)) {
    process.kill(session.pid, "SIGKILL");
    await session.done;
    spawnSync(factory, ["release", String(second), t.path, "--yes"], { stdio: "inherit" });
    claims.push(judge(release, released(t, second)));
    await drain(t);
    claims.push(judge("the released issue merges in a later session", closed(t, second)));
  } else claims.push(unverifiable(release, "the session ended first"));

  claims.push(await nothingLeft(t, "after the interruptions"));
  return claims;
}

const SCENARIOS = {
  "1": { title: "Scenario 1: drain", play: drainScenario },
  "3": { title: "Scenario 3: failure paths", play: failureScenario },
  "4": { title: "Scenario 4: interruptions", play: interruptionScenario },
};

const scenario = SCENARIOS[process.argv[2] as keyof typeof SCENARIOS];
if (!scenario) {
  console.log("Usage: npm run scenario -- <1|3|4>");
  process.exit(2);
}
const owner = gh("api", "user", "-q", ".login");
console.log(`${scenario.title} creates public throwaway repositories under ${owner},`);
console.log("runs real agents on your Claude usage window, and onboards this laptop.");
if ((await ask("Type yes to continue: ")) !== "yes") process.exit(1);

const targets: Target[] = [];
let claims: Claim[] = [];
try {
  claims = await scenario.play(owner, targets);
} catch (error) {
  claims = [unverifiable("the scenario runs to the end", (error as Error).message)];
}
const report = renderScenarioReport(scenario.title, targets.map((t) => t.repo), claims);
mkdirSync(join(base, "reports"), { recursive: true });
const file = join(base, "reports", `scenario-${process.argv[2]}-${Date.now()}.md`);
writeFileSync(file, report);
console.log(`\n${report}\nSaved to ${file}. Nothing was posted.`);
if (targets.length) {
  console.log("\nThe throwaway repositories are kept. To delete them (gh needs the delete_repo scope):");
  for (const t of targets) console.log(`  gh repo delete ${t.repo} --yes`);
}
process.exit(passed(claims) ? 0 : 1);
