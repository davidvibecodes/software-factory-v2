import { describe, expect, it } from "vitest";
import { checkSummary } from "../src/check-summary.js";

const plain = (text: string) => text;

describe("check summary", () => {
  it("keeps the last lines of the output inside a code block", () => {
    const output = Array.from({ length: 100 }, (_, i) => `line ${i}`).join("\n");
    const summary = checkSummary(output, plain);
    expect(summary).toContain("line 99");
    expect(summary).not.toContain("line 59\n");
    expect(summary.startsWith("Check output, redacted")).toBe(true);
    expect(summary.endsWith("```")).toBe(true);
  });

  it("redacts before it cuts, so a secret straddling the cut is still removed", () => {
    const output = `${"x".repeat(50)}SECRET-VALUE\n`;
    const seen: string[] = [];
    checkSummary(output, (text) => {
      seen.push(text);
      return text.replaceAll("SECRET-VALUE", "[redacted]");
    });
    expect(seen).toEqual([output]);
    expect(checkSummary(output, (t) => t.replaceAll("SECRET-VALUE", "[redacted]"))).toContain("[redacted]");
  });

  it("caps the size", () => {
    const summary = checkSummary("a".repeat(10_000), plain);
    expect(summary.length).toBeLessThan(4200);
  });
});
