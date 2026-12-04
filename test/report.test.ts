import { describe, expect, it } from "vitest";
import { finishedOutput, rateLimitEvent, usageLimitOutput } from "../src/fake-output.js";
import { makeRedactor, secretValues } from "../src/redact.js";
import { DID, laptop, queued } from "./session-harness.js";
import type { RunResult } from "../src/agent.js";

describe("redaction", () => {
  const redact = makeRedactor(
    secretValues({ MY_API_TOKEN: "env-value-123", HOME: "/home/x" }, ['DB_URL="from-untracked-file"\n# note\nexport PIN=ab\n']),
  );

  it.each([
    "ghp_abcdefghijklmnopqrstuvwxyz0123456789",
    "github_pat_11ABCDEFG0abcdefghij_klmnopqrstuvwxyz",
    "sk-ant-api03-abcdefghijklmnop",
    "AKIAABCDEFGHIJKLMNOP",
    "env-value-123",
    "from-untracked-file",
  ])("removes %s", (secret) => {
    expect(redact(`before ${secret} after`)).toBe("before [removed] after");
  });

  it("removes private keys, URL passwords and secret assignments", () => {
    expect(redact("-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----")).toBe("[removed]");
    expect(redact("postgres://me:hunter2@db/x")).toBe("postgres://me:[removed]@db/x");
    expect(redact("PASSWORD=hunter2 ok")).toBe("PASSWORD=[removed] ok");
  });

  it("leaves ordinary text and paths alone", () => {
    expect(redact("merged /home/x in 3 passes, ab")).toBe("merged /home/x in 3 passes, ab");
  });
});

const REVIEW: RunResult = { output: finishedOutput("agent-2"), commits: 0 };
const standing = async (h: ReturnType<typeof laptop>) =>
  (await h.gh.listIssues()).find((i) => h.gh.titles.get(i.number) === "factory sessions");

describe("session report", () => {
  const withUsage: RunResult = {
    output: [
      rateLimitEvent("allowed", "five_hour", 0.1),
      ...finishedOutput().slice(0, 1),
      JSON.stringify({ type: "result", is_error: false, usage: { input_tokens: 100, output_tokens: 20 } }),
    ],
    commits: 1,
  };

  it("is saved and posted to one standing issue, created once and never labelled", async () => {
    const h = laptop([withUsage, REVIEW, DID, REVIEW], [queued(3)]);
    const saved: string[] = [];
    h.deps.saveReport = async (text) => void saved.push(text);
    await h.start();
    h.gh.add(queued(4));
    await h.start();
    const issue = (await standing(h))!;
    expect(issue.labels).toEqual([]);
    expect([...h.gh.titles.values()]).toEqual(["factory sessions"]);
    const posted = h.gh.comments.filter((c) => c.number === issue.number);
    expect(posted).toHaveLength(2);
    expect(posted[0].body.startsWith("**Software factory**")).toBe(true);
    expect(posted[0].body).toContain("<!-- software-factory -->");
    for (const part of ["the queue is drained", "#3: merged", "implement: 120 tokens", "five_hour 10%"]) {
      expect(saved[0]).toContain(part);
    }
  });

  it("removes secrets and names saved work", async () => {
    const h = laptop([{ output: usageLimitOutput(), commits: 0 }]);
    h.deps.redact = (s) => s.replaceAll("usage limit", "[removed]");
    const report = await h.start();
    expect(h.gh.comments.at(-1)!.body).toContain("[removed]");
    expect(report.text).toContain("Saved work: #3");
  });

  it("is not posted by a session that claimed nothing", async () => {
    const h = laptop([], []);
    await h.start();
    expect(h.gh.comments).toEqual([]);
  });

  it("does not fail the session when posting fails", async () => {
    const h = laptop([DID, REVIEW]);
    h.gh.createIssue = async () => { throw new Error("issues are down"); };
    expect((await h.start()).stopped).toBe("the queue is drained");
  });
});

describe("during a session", () => {
  it("stops tagged processes after every run, even one that throws", async () => {
    const h = laptop([DID]); // the review run throws
    await h.start();
    expect(h.host.cleanups.filter((c) => c === "processes")).toHaveLength(2);
  });

  it("deletes old logs first, keeps each run's raw output and prints a line per step", async () => {
    const h = laptop([DID, REVIEW]);
    const events: string[] = [];
    h.deps.logs = {
      deleteOld: async () => void events.push("delete-old"),
      raw: async (n, kind) => void events.push(`raw ${n} ${kind}`),
    };
    h.deps.print = (line) => void events.push(line);
    await h.start();
    expect(events[0]).toBe("delete-old");
    expect(events).toContain("raw 3 implement");
    expect(events).toContain("#3: implement run");
    expect(events).toContain("#3: merged");
  });
});
