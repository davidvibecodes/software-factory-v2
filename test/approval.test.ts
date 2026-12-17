import { describe, expect, it } from "vitest";
import { humanApproved, type ReviewRecord } from "../src/approval.js";

const person = (login: string) => ({ login, type: "User" });
const bot = (login: string) => ({ login, type: "Bot" });
const review = (user: ReviewRecord["user"], state: string): ReviewRecord => ({ user, state });

describe("human approval", () => {
  it("counts an approval from a person, whoever they are", () => {
    expect(humanApproved([review(person("ana"), "APPROVED")])).toBe(true);
  });

  it("does not count an approval from a bot or an app", () => {
    expect(humanApproved([review(bot("github-actions[bot]"), "APPROVED")])).toBe(false);
  });

  it("does not count a comment, a pending review or a review with no user", () => {
    expect(
      humanApproved([review(person("ana"), "COMMENTED"), review(person("ana"), "PENDING"), review(null, "APPROVED")]),
    ).toBe(false);
  });

  it("uses each person's latest verdict", () => {
    expect(humanApproved([review(person("ana"), "APPROVED"), review(person("ana"), "CHANGES_REQUESTED")])).toBe(false);
    expect(humanApproved([review(person("ana"), "CHANGES_REQUESTED"), review(person("ana"), "APPROVED")])).toBe(true);
  });

  it("does not count an approval that was dismissed", () => {
    expect(humanApproved([review(person("ana"), "APPROVED"), review(person("ana"), "DISMISSED")])).toBe(false);
  });

  it("leaves an approval standing when a later comment is added", () => {
    expect(humanApproved([review(person("ana"), "APPROVED"), review(person("ana"), "COMMENTED")])).toBe(true);
  });

  it("counts one person's approval even when another person has asked for changes", () => {
    expect(
      humanApproved([review(person("ana"), "APPROVED"), review(person("ben"), "CHANGES_REQUESTED")]),
    ).toBe(true);
  });
});
