/**
 * Thread store. This is the schema the Swift Persistence package (GRDB) will
 * mirror; the spike uses bun:sqlite so the logic can be exercised today.
 *
 * Three ideas carry the design:
 *   - A thread is one conversation; each agent turn that changed code is one jj change.
 *   - Anchors tie a thread to layers by fingerprint, not by path id.
 *   - The database is a cache over jj. Threads and turns can be rebuilt from
 *     change descriptions if it's lost.
 */
import { Database } from "bun:sqlite";
import type { Fingerprint } from "../anchors/fingerprint";

export type AnchorStatus = "exact" | "moved" | "ambiguous" | "orphaned" | "manual";

export interface Thread {
  id: string;
  title: string;
  createdAt: number;
}

export interface Turn {
  id: number;
  threadId: string;
  prompt: string;
  summary: string;
  /** jj change id: stable through rewrites, unlike the commit hash. */
  changeId: string;
  /** Operation to restore to undo this turn (taken right before it). */
  opBefore: string;
  reverted: boolean;
  createdAt: number;
}

export interface Anchor {
  id: number;
  threadId: string;
  file: string;
  fingerprint: Fingerprint;
  /** Where the layer lives right now; null when orphaned or ambiguous. */
  nodeId: string | null;
  status: AnchorStatus;
  /** jj commit whose copy of `file` the fingerprint was taken from. The next re-anchor diffs against it. */
  baseCommit: string;
  updatedAt: number;
}

export interface LayerHistoryEntry {
  thread: Thread;
  turns: Turn[];
  /** "self" when the thread is anchored to the selected layer, "child" when to one inside it. */
  via: "self" | "child";
  anchorNodeId: string;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS threads (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS turns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  prompt TEXT NOT NULL,
  summary TEXT NOT NULL,
  change_id TEXT NOT NULL,
  op_before TEXT NOT NULL DEFAULT '',
  reverted INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  UNIQUE (thread_id, change_id)
);
CREATE TABLE IF NOT EXISTS anchors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  file TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  node_id TEXT,
  status TEXT NOT NULL,
  base_commit TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS anchors_by_file ON anchors(file);
CREATE INDEX IF NOT EXISTS turns_by_thread ON turns(thread_id);
`;

interface AnchorRow {
  id: number;
  thread_id: string;
  file: string;
  fingerprint: string;
  node_id: string | null;
  status: AnchorStatus;
  base_commit: string;
  updated_at: number;
}

interface TurnRow {
  id: number;
  thread_id: string;
  prompt: string;
  summary: string;
  change_id: string;
  op_before: string;
  reverted: number;
  created_at: number;
}

const toAnchor = (r: AnchorRow): Anchor => ({
  id: r.id,
  threadId: r.thread_id,
  file: r.file,
  fingerprint: JSON.parse(r.fingerprint) as Fingerprint,
  nodeId: r.node_id,
  status: r.status,
  baseCommit: r.base_commit,
  updatedAt: r.updated_at,
});

const toTurn = (r: TurnRow): Turn => ({
  id: r.id,
  threadId: r.thread_id,
  prompt: r.prompt,
  summary: r.summary,
  changeId: r.change_id,
  opBefore: r.op_before,
  reverted: r.reverted === 1,
  createdAt: r.created_at,
});

export class ThreadStore {
  readonly db: Database;
  private clock: () => number;

  constructor(path = ":memory:", clock: () => number = () => Date.now()) {
    this.db = new Database(path, { create: true, strict: true });
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    this.db.exec(SCHEMA);
    this.clock = clock;
  }

  close(): void {
    this.db.close();
  }

  createThread(id: string, title: string): Thread {
    const createdAt = this.clock();
    this.db.query("INSERT INTO threads (id, title, created_at) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING").run(id, title, createdAt);
    return this.thread(id)!;
  }

  thread(id: string): Thread | undefined {
    const r = this.db.query("SELECT id, title, created_at FROM threads WHERE id = ?").get(id) as
      | { id: string; title: string; created_at: number }
      | null;
    return r ? { id: r.id, title: r.title, createdAt: r.created_at } : undefined;
  }

  threads(): Thread[] {
    return (this.db.query("SELECT id, title, created_at FROM threads ORDER BY created_at, id").all() as {
      id: string;
      title: string;
      created_at: number;
    }[]).map((r) => ({ id: r.id, title: r.title, createdAt: r.created_at }));
  }

  addTurn(t: Omit<Turn, "id" | "reverted" | "createdAt">): Turn {
    this.db
      .query(
        `INSERT INTO turns (thread_id, prompt, summary, change_id, op_before, created_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(thread_id, change_id) DO NOTHING`,
      )
      .run(t.threadId, t.prompt, t.summary, t.changeId, t.opBefore, this.clock());
    return this.turns(t.threadId).find((x) => x.changeId === t.changeId)!;
  }

  turns(threadId: string): Turn[] {
    return (this.db.query("SELECT * FROM turns WHERE thread_id = ? ORDER BY created_at, id").all(threadId) as TurnRow[]).map(toTurn);
  }

  markReverted(turnId: number): void {
    this.db.query("UPDATE turns SET reverted = 1 WHERE id = ?").run(turnId);
  }

  /** One anchor per (thread, layer). Re-anchoring the same layer refreshes it instead of duplicating. */
  upsertAnchor(a: Omit<Anchor, "id" | "updatedAt">): Anchor {
    const existing = this.db
      .query("SELECT * FROM anchors WHERE thread_id = ? AND file = ? AND node_id = ?")
      .get(a.threadId, a.file, a.nodeId) as AnchorRow | null;
    if (existing) {
      this.updateAnchor(existing.id, a);
      return this.anchor(existing.id)!;
    }
    const res = this.db
      .query(
        `INSERT INTO anchors (thread_id, file, fingerprint, node_id, status, base_commit, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(a.threadId, a.file, JSON.stringify(a.fingerprint), a.nodeId, a.status, a.baseCommit, this.clock());
    return this.anchor(Number(res.lastInsertRowid))!;
  }

  updateAnchor(id: number, a: Partial<Omit<Anchor, "id" | "threadId" | "updatedAt">>): void {
    const cur = this.anchor(id);
    if (!cur) throw new Error(`No anchor ${id}`);
    const next = { ...cur, ...a };
    this.db
      .query(
        `UPDATE anchors SET file = ?, fingerprint = ?, node_id = ?, status = ?, base_commit = ?, updated_at = ? WHERE id = ?`,
      )
      .run(next.file, JSON.stringify(next.fingerprint), next.nodeId, next.status, next.baseCommit, this.clock(), id);
  }

  anchor(id: number): Anchor | undefined {
    const r = this.db.query("SELECT * FROM anchors WHERE id = ?").get(id) as AnchorRow | null;
    return r ? toAnchor(r) : undefined;
  }

  anchorsForFile(file: string): Anchor[] {
    return (this.db.query("SELECT * FROM anchors WHERE file = ? ORDER BY id").all(file) as AnchorRow[]).map(toAnchor);
  }

  anchorsForThread(threadId: string): Anchor[] {
    return (this.db.query("SELECT * FROM anchors WHERE thread_id = ? ORDER BY id").all(threadId) as AnchorRow[]).map(toAnchor);
  }

  orphans(): Anchor[] {
    return (this.db.query("SELECT * FROM anchors WHERE status IN ('orphaned', 'ambiguous') ORDER BY id").all() as AnchorRow[]).map(toAnchor);
  }

  /**
   * What the History section shows when a layer is selected: threads anchored to
   * it first, then threads anchored to layers inside it. A thread anchored to
   * several of these layers appears once.
   */
  historyFor(file: string, nodeId: string): LayerHistoryEntry[] {
    const rows = this.db
      .query(
        `SELECT * FROM anchors
         WHERE file = ? AND status IN ('exact', 'moved', 'manual')
           AND (node_id = ? OR node_id LIKE ? ESCAPE '\\')`,
      )
      .all(file, nodeId, `${nodeId.replace(/[\\%_]/g, (c) => `\\${c}`)}.%`) as AnchorRow[];

    const byThread = new Map<string, LayerHistoryEntry>();
    for (const a of rows.map(toAnchor)) {
      const via = a.nodeId === nodeId ? "self" : "child";
      const prev = byThread.get(a.threadId);
      if (prev && (prev.via === "self" || via === "child")) continue;
      const thread = this.thread(a.threadId)!;
      byThread.set(a.threadId, { thread, turns: this.turns(a.threadId), via, anchorNodeId: a.nodeId! });
    }
    const latest = (e: LayerHistoryEntry) => Math.max(e.thread.createdAt, ...e.turns.map((t) => t.createdAt));
    return [...byThread.values()].sort((x, y) => (x.via === y.via ? latest(y) - latest(x) : x.via === "self" ? -1 : 1));
  }
}
