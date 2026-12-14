import { describe, expect, it } from "vitest";
import { leanArgs } from "../src/lean-profile.js";

describe("lean run profile", () => {
  it("adds no arguments when off", () => {
    expect(leanArgs(false)).toEqual([]);
  });

  it("starts Claude with no MCP servers when on", () => {
    expect(leanArgs(true)).toEqual(["--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}']);
  });
});
