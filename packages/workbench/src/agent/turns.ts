/**
 * The ask bar's turns, kept in Smith's config folder: `workbench/turns/<id>/turn.json` and the
 * snapshot beside it (`snapshot.json.gz`). Never in the project. A kept or skipped turn drops its
 * snapshot; the record stays so the project's list still says what happened.
 *
 * Writes for one store go one at a time, so a turn finishing while I press Keep can't interleave.
 */

import { randomBytes } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { loadSnapshot, saveSnapshot, type Snapshot } from './snapshot'
import type { WorkbenchTurn } from './types'

/**
 * Turns kept per project: the newest MAX_TURNS_PER_PROJECT of any kind, and the project's history
 * (kept and reverted turns) up to MAX_HISTORY_PER_PROJECT. Older ones and their folders are removed.
 */
export const MAX_TURNS_PER_PROJECT = 30
export const MAX_HISTORY_PER_PROJECT = 500

export function newTurnId(): string {
  return `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`
}

const ID = /^[0-9a-z]+-[0-9a-f]{8}$/

export class TurnStore {
  private chain: Promise<unknown> = Promise.resolve()

  constructor(private readonly dir: string) {}

  private folder(id: string): string {
    if (!ID.test(id)) throw new Error('Unknown turn')
    return path.join(this.dir, id)
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain.then(fn, fn)
    this.chain = next.catch(() => undefined)
    return next
  }

  async get(id: string): Promise<WorkbenchTurn | null> {
    try {
      return JSON.parse(await readFile(path.join(this.folder(id), 'turn.json'), 'utf8')) as WorkbenchTurn
    } catch {
      return null
    }
  }

  /** Every turn on record, newest first */
  async all(): Promise<WorkbenchTurn[]> {
    let ids: string[]
    try {
      ids = (await readdir(this.dir)).filter(id => ID.test(id))
    } catch {
      return []
    }
    const turns = (await Promise.all(ids.map(id => this.get(id)))).filter((t): t is WorkbenchTurn => t !== null)
    return turns.sort((a, b) => b.createdAt - a.createdAt)
  }

  async forProject(projectId: string): Promise<WorkbenchTurn[]> {
    return (await this.all()).filter(t => t.projectId === projectId)
  }

  async create(turn: WorkbenchTurn, snapshot: Snapshot): Promise<WorkbenchTurn> {
    return this.serial(async () => {
      const folder = this.folder(turn.id)
      await mkdir(folder, { recursive: true })
      await saveSnapshot(path.join(folder, 'snapshot.json.gz'), snapshot)
      await this.write(turn)
      await this.prune(turn.projectId)
      return turn
    })
  }

  /** Changes a turn; `fn` gets the stored one and returns the new one (or null to leave it) */
  async update(id: string, fn: (turn: WorkbenchTurn) => WorkbenchTurn | null | Promise<WorkbenchTurn | null>): Promise<WorkbenchTurn | null> {
    return this.serial(async () => {
      const current = await this.get(id)
      if (!current) return null
      const next = await fn(current)
      if (!next) return current
      await this.write(next)
      return next
    })
  }

  async snapshot(id: string): Promise<Snapshot> {
    return loadSnapshot(path.join(this.folder(id), 'snapshot.json.gz'))
  }

  /** Where a kept turn's before-and-after copies live (agent/history.ts saveKeptFiles) */
  keptPath(id: string): string {
    return path.join(this.folder(id), 'kept.json.gz')
  }

  async dropSnapshot(id: string): Promise<void> {
    await rm(path.join(this.folder(id), 'snapshot.json.gz'), { force: true })
  }

  private async write(turn: WorkbenchTurn): Promise<void> {
    const file = path.join(this.folder(turn.id), 'turn.json')
    const tmp = `${file}.tmp`
    await writeFile(tmp, JSON.stringify(turn, null, 2), 'utf8')
    await rename(tmp, file)
  }

  /** Keeps the newest MAX_TURNS_PER_PROJECT; never removes one still waiting for keep or skip */
  private async prune(projectId: string): Promise<void> {
    const turns = await this.forProject(projectId)
    const open = (t: WorkbenchTurn) => t.status === 'running' || t.status === 'checking' || t.status === 'ready'
    const history = (t: WorkbenchTurn) => t.status === 'kept' || t.status === 'reverted'
    const older = turns.slice(MAX_TURNS_PER_PROJECT).filter(t => !open(t))
    const keptHistory = new Set(turns.filter(history).slice(0, MAX_HISTORY_PER_PROJECT).map(t => t.id))
    for (const old of older.filter(t => !keptHistory.has(t.id))) {
      await rm(this.folder(old.id), { recursive: true, force: true })
    }
  }
}
