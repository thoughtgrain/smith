/**
 * LayerHistory: the glue between the agent, jj, and the thread store.
 *
 * In the app this splits across AgentKit (turns), WorkspaceKit (jj, file
 * watching), and the sidecar (fingerprints, re-anchoring). Here it's one class
 * so the whole loop can be exercised end to end.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseJsx } from "../adapters/react-jsx/parse";
import { patchJsx, type PatchOp } from "../adapters/react-jsx/patch";
import { fingerprint } from "../anchors/fingerprint";
import { buildLineMap } from "../anchors/linemap";
import { indexFile, resolveAnchor } from "../anchors/resolve";
import { layersTouched } from "../anchors/touched";
import { loadProjectTheme, type TailwindTheme } from "../styling/tailwind/theme";
import { Jj, THREAD_TRAILER, trailers } from "./jj";
import type { Anchor, AnchorStatus, ThreadStore, Turn } from "./store";

export interface AgentTurnInput {
  threadId: string;
  /** Used when the thread is new. */
  title: string;
  prompt: string;
  /** One line; becomes the jj change description. */
  summary: string;
  file: string;
  ops: PatchOp[];
}

export interface SyncReport {
  file: string;
  checked: number;
  skipped: number;
  byStatus: Partial<Record<AnchorStatus, number>>;
  ms: number;
}

const JSX_FILE = /\.(t|j)sx$/;

export class LayerHistory {
  private theme: TailwindTheme;

  constructor(
    readonly root: string,
    readonly jj: Jj,
    readonly store: ThreadStore,
  ) {
    this.theme = loadProjectTheme(root).theme;
  }

  /** Call after a stylesheet with an @theme block changes. */
  reloadTheme(): void {
    this.theme = loadProjectTheme(this.root).theme;
  }

  private abs(file: string): string {
    const abs = path.resolve(this.root, file);
    const rel = path.relative(this.root, abs);
    if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error(`${file} is outside the project`);
    return abs;
  }

  read(file: string): string | undefined {
    const abs = this.abs(file);
    return existsSync(abs) ? readFileSync(abs, "utf8") : undefined;
  }

  /**
   * One agent turn = one jj change, described with a thread trailer. The
   * layers it touched get anchored to the thread.
   */
  agentTurn(input: AgentTurnInput): Turn {
    const { threadId, file, ops } = input;
    this.syncFile(file); // bring everyone else's anchors up to date first

    // Edits I made in my editor shouldn't be swept into the agent's change.
    if (!this.jj.isEmpty("@")) this.jj.newChange();
    const opBefore = this.jj.headOperation();

    const before = this.read(file);
    if (before === undefined) throw new Error(`${file} doesn't exist`);
    const { source } = patchJsx(before, file, ops, { theme: this.theme });
    writeFileSync(this.abs(file), source);

    this.store.createThread(threadId, input.title);
    this.jj.describe(`${input.summary}\n\n${THREAD_TRAILER}: ${threadId}`);
    const rev = this.jj.current();
    this.jj.newChange();

    const turn = this.store.addTurn({ threadId, prompt: input.prompt, summary: input.summary, changeId: rev.changeId, opBefore });

    const parsed = parseJsx(source, file);
    for (const nodeId of new Set(ops.flatMap((o) => ("id" in o ? [o.id] : [])))) {
      this.store.upsertAnchor({
        threadId,
        file,
        fingerprint: fingerprint(parsed, nodeId),
        nodeId,
        status: "exact",
        baseCommit: rev.commitId,
      });
    }
    this.syncFile(file); // other threads anchored in this file may have shifted
    return turn;
  }

  /**
   * Re-anchors every thread in a file against what's on disk now. The app calls
   * this from FSEvents; the old copy of the file comes from jj, so anchors
   * follow line moves even across commits made outside Workbench.
   */
  syncFile(file: string): SyncReport {
    const t0 = performance.now();
    const anchors = this.store.anchorsForFile(file);
    const report: SyncReport = { file, checked: 0, skipped: 0, byStatus: {}, ms: 0 };
    if (anchors.length === 0) return report;

    const head = this.jj.current(); // also snapshots the working copy
    const now = this.read(file);
    const parsed = now === undefined ? undefined : parseJsx(now, file);
    const index = parsed ? indexFile(parsed) : [];
    const oldCopies = new Map<string, string | undefined>();

    for (const a of anchors) {
      report.checked++;
      if (!parsed || now === undefined) {
        this.store.updateAnchor(a.id, { nodeId: null, status: "orphaned" });
        bump(report, "orphaned");
        continue;
      }
      if (!oldCopies.has(a.baseCommit)) oldCopies.set(a.baseCommit, this.jj.fileAt(a.baseCommit, file));
      const old = oldCopies.get(a.baseCommit);

      // Nothing changed since this anchor was last resolved: keep it as is.
      if (old === now && a.nodeId) {
        report.skipped++;
        if (a.baseCommit !== head.commitId) this.store.updateAnchor(a.id, { baseCommit: head.commitId });
        bump(report, a.status);
        continue;
      }

      const res = resolveAnchor(a.fingerprint, parsed, { index, lineMap: old !== undefined ? buildLineMap(old, now) : undefined });
      if (res.status === "exact" || res.status === "moved") {
        const status: AnchorStatus = a.status === "manual" ? "manual" : res.status;
        this.store.updateAnchor(a.id, { nodeId: res.nodeId, fingerprint: res.fingerprint, status, baseCommit: head.commitId });
        bump(report, status);
      } else {
        // Keep the last good fingerprint and base, so the layer can be found again if it comes back.
        this.store.updateAnchor(a.id, { nodeId: null, status: res.status });
        bump(report, res.status);
      }
    }
    report.ms = performance.now() - t0;
    return report;
  }

  /** Drops an orphaned (or any) thread anchor onto a layer the user picked. */
  reattach(anchorId: number, nodeId: string): Anchor {
    const a = this.store.anchor(anchorId);
    if (!a) throw new Error(`No anchor ${anchorId}`);
    const source = this.read(a.file);
    if (source === undefined) throw new Error(`${a.file} doesn't exist`);
    const head = this.jj.current();
    this.store.updateAnchor(anchorId, {
      nodeId,
      fingerprint: fingerprint(parseJsx(source, a.file), nodeId),
      status: "manual",
      baseCommit: head.commitId,
    });
    return this.store.anchor(anchorId)!;
  }

  /**
   * Reverts one turn without touching anything that came after it: jj abandons
   * the change and rebases its descendants. If a later change depended on it,
   * jj records a conflict instead of failing, and the canvas shows both sides.
   */
  revertTurn(turnId: number): string[] {
    const turn = this.store.db.query("SELECT thread_id FROM turns WHERE id = ?").get(turnId) as { thread_id: string } | null;
    if (!turn) throw new Error(`No turn ${turnId}`);
    const t = this.store.turns(turn.thread_id).find((x) => x.id === turnId)!;
    const files = this.jj.changedFiles(t.changeId);
    this.jj.abandon(t.changeId);
    this.store.markReverted(turnId);
    for (const f of files) this.syncFile(f);
    return files;
  }

  /**
   * Rebuilds threads, turns, and anchors from jj alone: thread ids come from
   * change trailers, and anchors from the layers each change's diff touched.
   * The database is a cache; this proves it.
   */
  rebuildFromJj(): { threads: number; turns: number; anchors: number } {
    const changes = this.jj.changesForThread().reverse(); // oldest first
    let turns = 0;
    let anchors = 0;
    const touchedFiles = new Set<string>();

    for (const c of changes) {
      const threadId = trailers(c.description)[THREAD_TRAILER];
      if (!threadId) continue;
      const summary = c.description.split("\n")[0]!.trim();
      if (!this.store.thread(threadId)) this.store.createThread(threadId, summary);
      this.store.addTurn({ threadId, prompt: "", summary, changeId: c.changeId, opBefore: "" });
      turns++;

      for (const file of this.jj.changedFiles(c.changeId).filter((f) => JSX_FILE.test(f))) {
        const after = this.jj.fileAt(c.commitId, file);
        if (after === undefined) continue;
        const before = this.jj.fileAt(`${c.commitId}-`, file) ?? "";
        for (const fp of layersTouched(before, after, file)) {
          this.store.upsertAnchor({ threadId, file, fingerprint: fp, nodeId: fp.nodeId, status: "exact", baseCommit: c.commitId });
          anchors++;
        }
        touchedFiles.add(file);
      }
    }
    for (const f of touchedFiles) this.syncFile(f);
    return { threads: this.store.threads().length, turns, anchors };
  }
}

function bump(r: SyncReport, s: AnchorStatus) {
  r.byStatus[s] = (r.byStatus[s] ?? 0) + 1;
}
