import type { LaptopFs, Probes, TargetProbes, Tool } from "./probes.js";

export class FakeLaptop implements LaptopFs {
  readonly files = new Map<string, string>();
  readonly dirs = new Set<string>();
  readonly links = new Map<string, string>();

  private all() {
    return [...this.files.keys(), ...this.dirs, ...this.links.keys()];
  }

  async readFile(path: string) {
    return this.files.get(path) ?? null;
  }

  async writeFile(path: string, text: string) {
    this.files.set(path, text);
  }

  async exists(path: string) {
    return this.all().some((p) => p === path || p.startsWith(`${path}/`));
  }

  async readLink(path: string) {
    return this.links.get(path) ?? null;
  }

  async list(dir: string) {
    const under = this.all().filter((p) => p.startsWith(`${dir}/`));
    return [...new Set(under.map((p) => p.slice(dir.length + 1).split("/")[0]))].sort();
  }

  async mkdirp(dir: string) {
    this.dirs.add(dir);
  }

  async symlink(target: string, path: string) {
    if (await this.exists(path)) throw new Error(`${path} exists`);
    this.links.set(path, target);
  }
}

export class FakeProbes implements Probes {
  wsl = true;
  root = false;
  env: Record<string, string | undefined> = {};
  versions: Partial<Record<Tool, string>> = { node: "22.22.1", claude: "2.1.336", gh: "2.46.0", git: "2.53.0" };
  git: Record<string, string> = { "user.name": "F", "user.email": "f@example.com" };
  gh: string | null = "founder";
  claude = true;
  repo = { behind: false, dirty: false };
  pluginList: { id: string; enabled: boolean }[] = [];
  weekly: number | undefined = 0.2;

  async isWsl() { return this.wsl; }
  async isRoot() { return this.root; }
  async toolVersion(tool: Tool) { return this.versions[tool] ?? null; }
  async gitConfig(key: string) { return this.git[key] ?? null; }
  async ghLogin() { return this.gh; }
  async claudeSignedIn() { return this.claude; }
  async factoryRepo() { return this.repo; }
  async plugins() { return this.pluginList; }
  async weeklyUse() { return this.weekly; }
}

export class FakeTarget implements TargetProbes {
  permission = "write";
  issuesEnabled = true;
  squashAllowed = true;
  requiresApproval = false;
  labels: string[] = [];
  files: Record<string, string> = {};
  ignored = true;
  result: "green" | "red" = "green";
  cloned = false;
  readonly created: string[] = [];
  readonly ran: { setup: string; check: string }[] = [];

  async info() {
    const { permission, issuesEnabled, squashAllowed, requiresApproval, labels } = this;
    return { permission, issuesEnabled, squashAllowed, requiresApproval, labels: [...labels] };
  }
  async ensureClone() { this.cloned = true; }
  async readDefaultBranch(path: string) { return this.files[path] ?? null; }
  async isIgnored() { return this.ignored; }
  async runOnDefaultBranch(commands: { setup: string; check: string }) {
    this.ran.push(commands);
    return this.result;
  }
  async createLabel(name: string) {
    this.created.push(name);
    this.labels.push(name);
  }
}
