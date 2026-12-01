/**
 * Thin wrapper over the `jj` CLI. In the app this is WorkspaceKit (Swift,
 * `Process`); the spike uses the same commands so the port is mechanical.
 *
 * Every call snapshots the working copy first (that's jj's default), so the
 * moment I ask jj anything, edits made in an editor are already recorded.
 */
import { spawnSync } from "node:child_process";

export class JjError extends Error {
  constructor(
    message: string,
    public readonly args: string[],
    public readonly stderr: string,
  ) {
    super(message);
    this.name = "JjError";
  }
}

export interface Rev {
  changeId: string;
  commitId: string;
}

export interface LoggedChange extends Rev {
  description: string;
}

/** Field and record separators that can't appear in a template's own output by accident. */
const FS = "<<wb-f>>";
const RS = "<<wb-r>>";

export const THREAD_TRAILER = "Workbench-Thread";

export class Jj {
  constructor(
    readonly cwd: string,
    readonly bin = process.env.WORKBENCH_JJ ?? "jj",
    private readonly identity = { name: "Workbench", email: "workbench@localhost" },
  ) {}

  run(args: string[], opts: { allowFail?: boolean } = {}): string {
    const res = spawnSync(this.bin, ["--no-pager", "--color=never", ...args], {
      cwd: this.cwd,
      encoding: "utf8",
      env: { ...process.env, JJ_USER: this.identity.name, JJ_EMAIL: this.identity.email },
      maxBuffer: 64 * 1024 * 1024,
    });
    if (res.error) throw new JjError(`Could not run ${this.bin}: ${res.error.message}`, args, "");
    if (res.status !== 0 && !opts.allowFail) {
      throw new JjError(`jj ${args.join(" ")} failed (${res.status}): ${res.stderr.trim()}`, args, res.stderr);
    }
    return res.stdout;
  }

  /** Colocated init: `.git` stays a normal Git repo, `.jj` sits beside it and Git ignores it. */
  initColocated(): void {
    this.run(["git", "init", "--colocate"]);
  }

  /** The working-copy change, after snapshotting any edits on disk. */
  current(): Rev {
    return this.rev("@");
  }

  rev(revset: string): Rev {
    const out = this.run(["log", "--no-graph", "-r", revset, "-T", `change_id ++ "${FS}" ++ commit_id ++ "${RS}"`]);
    const rec = out.split(RS).filter((r) => r.trim())[0];
    if (!rec) throw new JjError(`No revision matches ${revset}`, [revset], "");
    const [changeId, commitId] = rec.split(FS).map((s) => s.trim());
    return { changeId: changeId!, commitId: commitId! };
  }

  log(revset: string): LoggedChange[] {
    const out = this.run([
      "log", "--no-graph", "-r", revset,
      "-T", `change_id ++ "${FS}" ++ commit_id ++ "${FS}" ++ description ++ "${RS}"`,
    ]);
    return out
      .split(RS)
      .filter((r) => r.trim())
      .map((rec) => {
        const [changeId, commitId, description] = rec.split(FS);
        return { changeId: changeId!.trim(), commitId: commitId!.trim(), description: description ?? "" };
      });
  }

  isEmpty(revset: string): boolean {
    return this.run(["log", "--no-graph", "-r", `(${revset}) & empty()`, "-T", `"x"`]).trim() === "x";
  }

  /** Removes a change; descendants are rebased onto its parent. */
  abandon(revset: string): void {
    this.run(["abandon", revset]);
  }

  describe(message: string, revset = "@"): void {
    this.run(["describe", "-r", revset, "-m", message]);
  }

  /** Starts a fresh empty change on top of @, so the next edits don't land in the last one. */
  newChange(): void {
    this.run(["new"]);
  }

  /** File contents at a revision. Works for rewritten (hidden) commits too, until `jj util gc`. */
  fileAt(revset: string, path: string): string | undefined {
    const res = spawnSync(this.bin, ["--no-pager", "--color=never", "file", "show", "-r", revset, "--", path], {
      cwd: this.cwd,
      encoding: "utf8",
      env: { ...process.env, JJ_USER: this.identity.name, JJ_EMAIL: this.identity.email },
    });
    return res.status === 0 ? res.stdout : undefined;
  }

  diff(revset: string, paths: string[] = []): string {
    return this.run(["diff", "--git", "-r", revset, ...(paths.length ? ["--", ...paths] : [])]);
  }

  changedFiles(revset: string): string[] {
    return this.run(["diff", "--name-only", "-r", revset])
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
  }

  /** Id of the latest operation; restoring to it undoes everything after, files included. */
  headOperation(): string {
    return this.run(["op", "log", "--no-graph", "-n", "1", "-T", `id ++ "${RS}"`]).split(RS)[0]!.trim();
  }

  restoreOperation(opId: string): void {
    this.run(["op", "restore", opId]);
  }

  opDescriptions(limit = 20): string[] {
    return this.run(["op", "log", "--no-graph", "-n", String(limit), "-T", `description ++ "${RS}"`])
      .split(RS)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  /** All changes a thread produced, found through the trailer, so history survives losing the database. */
  changesForThread(threadId?: string): LoggedChange[] {
    const needle = threadId ? `${THREAD_TRAILER}: ${threadId}` : `${THREAD_TRAILER}:`;
    return this.log(`description(substring:${JSON.stringify(needle)}) & ~empty()`);
  }
}

/** Reads `Key: value` trailers from the last paragraph of a description. */
export function trailers(description: string): Record<string, string> {
  const paras = description.trim().split(/\n\s*\n/);
  const last = paras.at(-1) ?? "";
  const out: Record<string, string> = {};
  for (const line of last.split("\n")) {
    const m = /^([A-Za-z][\w-]*):\s*(.+)$/.exec(line.trim());
    if (m) out[m[1]!] = m[2]!;
  }
  return out;
}
