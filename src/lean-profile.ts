// The lean run profile: Claude starts with no MCP servers from the founder's configuration. Off by default until a
// measured run decides the default (spec: Lean run profile; ADR 0001).
// With --strict-mcp-config only the servers in --mcp-config are used, and this configuration has none.
// Claude.ai connectors are not covered by these flags.
export function leanArgs(lean: boolean): string[] {
  return lean ? ["--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}'] : [];
}
