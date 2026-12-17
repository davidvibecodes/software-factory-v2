// The boundaries for onboarding and preflight: the laptop's files, and `gh`, `claude` and git probes.
// Tests use the fakes in fake-probes.ts.

export interface Paths {
  home: string;
  factoryRepo: string; // the checkout the factory's code runs from
  targetDir: string; // ~/.software-factory/<owner>/<repo>
  progressCopy: string; // ~/.software-factory/progress: the progress repository, on its stable tag
  skillsCopy: string; // ~/.software-factory/skills: the skills repository, at the pin
  stateCopy: string; // ~/.software-factory/state: a clone of the state repository
  syncRecord: string; // ~/.software-factory/sync.json: when each copy was last synced, and access
}

export interface LaptopFs {
  readFile(path: string): Promise<string | null>;
  writeFile(path: string, text: string): Promise<void>;
  exists(path: string): Promise<boolean>; // a file, folder or link
  readLink(path: string): Promise<string | null>;
  list(dir: string): Promise<string[]>; // entry names, hidden ones included; empty if absent
  mkdirp(dir: string): Promise<void>;
  symlink(target: string, path: string): Promise<void>;
}

export type Tool = "node" | "claude" | "gh" | "git";

export interface Probes {
  isWsl(): Promise<boolean>;
  isRoot(): Promise<boolean>;
  env: Record<string, string | undefined>;
  toolVersion(tool: Tool): Promise<string | null>;
  gitConfig(key: string): Promise<string | null>;
  ghLogin(): Promise<string | null>;
  claudeSignedIn(): Promise<boolean>;
  factoryRepo(): Promise<{ dirty: boolean }>; // local changes only; the copies are checked by the sync
  plugins(): Promise<{ id: string; enabled: boolean }[]>;
  weeklyUse(): Promise<number | undefined>; // makes one small Claude call
}

export interface TargetProbes {
  info(): Promise<{
    permission: string;
    issuesEnabled: boolean;
    squashAllowed: boolean;
    requiresApproval: boolean;
    labels: string[];
  }>;
  ensureClone(): Promise<void>; // the factory's own clone, never the founder's checkout
  readDefaultBranch(path: string): Promise<string | null>;
  isIgnored(path: string): Promise<boolean>;
  runOnDefaultBranch(commands: { setup: string; check: string }): Promise<"green" | "red">;
  createLabel(name: string): Promise<void>; // used by onboarding only
}
