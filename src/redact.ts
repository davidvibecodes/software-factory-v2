// Removes secrets from anything bound for GitHub.

const REMOVED = "[removed]";
const MIN_VALUE = 6; // shorter values would blank out ordinary words
const SECRET_NAME = /(TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|PRIVATE_?KEY|ACCESS_?KEY|CREDENTIAL)/i;

const PATTERNS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, REMOVED],
  [/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,})/g, REMOVED],
  [/\bsk-[A-Za-z0-9_-]{16,}/g, REMOVED],
  [/\bAKIA[0-9A-Z]{16}\b/g, REMOVED],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, REMOVED],
  [/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g, REMOVED],
  [/(\bBearer\s+)[\w.~+/-]{16,}=*/g, `$1${REMOVED}`],
  [/(:\/\/[^/\s:@]+:)[^/\s@]+(?=@)/g, `$1${REMOVED}`],
  [/\b([A-Za-z_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY)[A-Za-z_]*\s*[=:]\s*)["']?(?!\[removed\])[^\s"']+["']?/gi, `$1${REMOVED}`],
];

// The values of secret-named environment variables, and every value in the target's untracked files.
export function secretValues(env: Record<string, string | undefined>, untrackedFiles: string[]): string[] {
  const values = Object.entries(env)
    .filter(([name]) => SECRET_NAME.test(name))
    .map(([, value]) => value ?? "");
  for (const file of untrackedFiles) {
    for (const line of file.split("\n")) {
      if (line.trim().startsWith("#")) continue;
      const match = line.match(/[=:]\s*(.+?)[,;]?\s*$/);
      if (match) values.push(match[1].replace(/^["']|["']$/g, ""));
    }
  }
  return values.filter((v) => v.length >= MIN_VALUE);
}

export function makeRedactor(values: string[] = []): (text: string) => string {
  const longestFirst = [...values].sort((a, b) => b.length - a.length);
  return (text) => {
    for (const value of longestFirst) text = text.replaceAll(value, REMOVED);
    for (const [pattern, replacement] of PATTERNS) text = text.replace(pattern, replacement);
    return text;
  };
}
