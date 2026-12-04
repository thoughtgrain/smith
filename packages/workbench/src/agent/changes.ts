/**
 * What a turn changed (the snapshot against the project now), and putting it back (Skip).
 *
 * Skip is careful in one direction: it only restores a file that's still exactly as the turn left
 * it. A file edited after the turn (in an editor, on the canvas, by a later turn) is left alone and
 * listed, so Skip never throws away work that wasn't the turn's.
 */

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createTwoFilesPatch } from 'diff'
import { hashOf, readCurrent, type Snapshot } from './snapshot'
import type { TurnChange } from './types'

/** A diff past this many characters is cut, with a note; the file itself is untouched */
export const DIFF_MAX_CHARS = 60_000

function countLines(patch: string): { added: number; removed: number } {
  let added = 0
  let removed = 0
  for (const line of patch.split('\n')) {
    if (line.startsWith('+') && !line.startsWith('+++')) added++
    else if (line.startsWith('-') && !line.startsWith('---')) removed++
  }
  return { added, removed }
}

function trimDiff(patch: string): string {
  if (patch.length <= DIFF_MAX_CHARS) return patch
  return `${patch.slice(0, DIFF_MAX_CHARS)}\n… (the rest of this diff is left out; the file has all of it)\n`
}

/** Pure: the changes between two sets of files */
export function diffFiles(before: Record<string, string>, after: Record<string, string>): TurnChange[] {
  const changes: TurnChange[] = []
  const names = new Set([...Object.keys(before), ...Object.keys(after)])
  for (const file of [...names].sort()) {
    const a = before[file]
    const b = after[file]
    if (a === b) continue
    const kind: TurnChange['kind'] = a === undefined ? 'added' : b === undefined ? 'deleted' : 'modified'
    const patch = createTwoFilesPatch(`a/${file}`, `b/${file}`, a ?? '', b ?? '', undefined, undefined, { context: 3 })
    changes.push({
      file,
      kind,
      diff: trimDiff(patch),
      ...countLines(patch),
      ...(b !== undefined ? { afterHash: hashOf(b) } : {}),
    })
  }
  return changes
}

export async function changesSince(snapshot: Snapshot): Promise<TurnChange[]> {
  return diffFiles(snapshot.files, await readCurrent(snapshot.root))
}

function inRoot(root: string, rel: string): string {
  const abs = path.resolve(root, rel)
  const back = path.relative(root, abs)
  if (back.startsWith('..') || path.isAbsolute(back)) throw new Error(`${rel} is outside the project`)
  return abs
}

/**
 * Puts each changed file back as the snapshot had it, if it's still as the turn left it.
 * Returns what was restored and what was left because it changed since.
 */
export async function restoreChanges(snapshot: Snapshot, changes: readonly TurnChange[]): Promise<{ restored: string[]; leftAsIs: string[] }> {
  const root = path.resolve(snapshot.root)
  const restored: string[] = []
  const leftAsIs: string[] = []
  for (const change of changes) {
    const abs = inRoot(root, change.file)
    let current: string | undefined
    try {
      current = await readFile(abs, 'utf8')
    } catch {
      current = undefined
    }
    const unchangedSince = change.kind === 'deleted' ? current === undefined : current !== undefined && hashOf(current) === change.afterHash
    if (!unchangedSince) {
      leftAsIs.push(change.file)
      continue
    }
    if (change.kind === 'added') {
      await rm(abs, { force: true })
    } else {
      const before = snapshot.files[change.file]
      if (before === undefined) { leftAsIs.push(change.file); continue }
      await mkdir(path.dirname(abs), { recursive: true })
      await writeFile(abs, before, 'utf8')
    }
    restored.push(change.file)
  }
  return { restored, leftAsIs }
}
