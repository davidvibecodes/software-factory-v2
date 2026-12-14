// The check output as the redacted summary posted on the pull request: its last lines, capped in size.
// Redaction runs on the whole output first, so a secret cut in two by the tail is still removed.
const LINES = 40;
const MAX_CHARS = 4000;

export function checkSummary(output: string, redact: (text: string) => string): string {
  const lines = redact(output).trimEnd().split("\n");
  let tail = lines.slice(-LINES).join("\n");
  if (tail.length > MAX_CHARS) tail = `...${tail.slice(-MAX_CHARS)}`;
  return `Check output, redacted (last ${LINES} lines at most):\n\n\`\`\`\n${tail}\n\`\`\``;
}
