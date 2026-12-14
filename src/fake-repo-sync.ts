import type { RepoPort } from "./repo-sync.js";

interface Upstream {
  tags: Map<string, string>; // tag -> commit
  files: Map<string, Record<string, string>>; // commit -> files
}

// In-memory repositories and laptop copies. `offline` makes every GitHub call fail.
export class FakeRepoPort implements RepoPort {
  readonly upstream = new Map<string, Upstream>();
  readonly copies = new Map<string, { repo: string; commit: string | null; dirty: boolean }>();
  readonly permissions = new Map<string, string>(); // default: write
  offline = false;

  // Publishes a commit of a repository, tagged when a tag is given.
  release(repo: string, commit: string, files: Record<string, string>, tag?: string): void {
    const up = this.upstream.get(repo) ?? { tags: new Map(), files: new Map() };
    up.files.set(commit, files);
    if (tag) up.tags.set(tag, commit);
    this.upstream.set(repo, up);
  }

  private check(): void {
    if (this.offline) throw new Error("GitHub cannot be reached");
  }

  async fetch(repo: string, dir: string): Promise<void> {
    this.check();
    if (!this.copies.has(dir)) this.copies.set(dir, { repo, commit: null, dirty: false });
  }

  async commitOfTag(dir: string, tag: string): Promise<string | null> {
    this.check();
    const repo = this.copies.get(dir)?.repo ?? "";
    return this.upstream.get(repo)?.tags.get(tag) ?? null;
  }

  async readFile(dir: string, path: string): Promise<string | null> {
    const copy = this.copies.get(dir);
    if (!copy?.commit) return null;
    return this.upstream.get(copy.repo)?.files.get(copy.commit)?.[path] ?? null;
  }

  async isDirty(dir: string): Promise<boolean> {
    return this.copies.get(dir)?.dirty ?? false;
  }

  async checkout(dir: string, commit: string): Promise<void> {
    const copy = this.copies.get(dir);
    if (!copy) throw new Error(`no copy at ${dir}`);
    copy.commit = commit;
  }

  async permission(repo: string): Promise<string> {
    this.check();
    return this.permissions.get(repo) ?? "write";
  }
}
