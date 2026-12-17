import { describe, expect, it } from "vitest";
import type { RunResult } from "../src/agent.js";
import { cutOutput } from "../src/fake-output.js";
import { FakeStateRepo } from "../src/fake-state-repo.js";
import { interruptionRef, stateLedger } from "../src/interruptions.js";
import { laptop } from "./session-harness.js";

const CUT: RunResult = { output: cutOutput(), commits: 0 };

describe("interruption ledger", () => {
  it("counts each claim once, however many times it is counted", async () => {
    const ledger = stateLedger(new FakeStateRepo(), "owner/repo");
    expect(await ledger.record(3, "claim-a")).toBe(1);
    expect(await ledger.record(3, "claim-a")).toBe(1);
    expect(await ledger.record(3, "claim-b")).toBe(2);
    expect(await ledger.count(3)).toBe(2);
    expect(await ledger.count(4)).toBe(0);
  });

  it("starts again when cleared", async () => {
    const ledger = stateLedger(new FakeStateRepo(), "owner/repo");
    await ledger.record(3, "claim-a");
    await ledger.clear(3);
    expect(await ledger.count(3)).toBe(0);
    expect(await ledger.record(3, "claim-b")).toBe(1);
  });

  it("keeps targets apart in one state repository", async () => {
    const repo = new FakeStateRepo();
    await stateLedger(repo, "owner/a").record(3, "claim-a");
    expect(await stateLedger(repo, "owner/b").count(3)).toBe(0);
    expect(interruptionRef("owner/a", 3)).toBe("refs/factory/interruptions/owner--a/3");
  });
});

describe("interruptions across laptops", () => {
  it("sends the third counted interruption to a human, whichever laptops they happened on", async () => {
    const first = laptop([CUT]);
    await first.start();
    expect(await first.ledger.count(3)).toBe(1);

    const second = laptop([CUT], [], { gh: first.gh, ledger: first.ledger });
    await second.start();
    expect((await first.gh.getIssue(3)).labels).toEqual(["ready-for-agent"]);

    const third = laptop([CUT], [], { gh: first.gh, ledger: first.ledger });
    await third.start();
    expect((await first.gh.getIssue(3)).labels).toEqual(["ready-for-human", "agent:blocked"]);
    expect(await first.ledger.count(3)).toBe(0);
  });
});
