/**
 * Workbench history (docs/workbench/plan.md → History, step 6): each ask-bar turn I keep is one
 * entry in the project's history, tied to the layers it touched, and can be reverted on its own.
 *
 * - **Threads on layers.** When a turn settles, the layers whose opening line it changed are
 *   fingerprinted (`layersTouched`). Opening a file resolves those fingerprints against it, so a
 *   layer's history follows it through edits and moves. A fingerprint that finds no layer, or
 *   several, goes to the orphaned tray, where I can attach it to a layer by hand.
 * - **Revert.** With jj in the project, a turn is its own jj change (Workbench-Thread trailer) and
 *   reverting abandons it: jj rebases what came after and records a conflict rather than failing.
 *   Without jj, the files as they were before and after the turn are kept when I keep it, and a
 *   revert puts each file back if it's still as the turn left it, or applies the turn's diff in
 *   reverse when later edits touched other lines. A file it can't put back is listed, untouched.
 *
 * Node only. Nothing here uses SQLite: the turn records are the history, and jj (when present)
 * can rebuild them (`Workbench-Thread` trailers).
 */

import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { applyPatch, structuredPatch } from 'diff'
import { parseJsx } from '../adapters/react-jsx/parse'
import { fingerprint as fingerprintNode } from '../anchors/fingerprint'
import { indexFile, resolveAnchor } from '../anchors/resolve'
import { layersTouched } from '../anchors/touched'
import { Jj, THREAD_TRAILER } from '../history/jj'
import type { ResolvedAnchor, TurnAnchor, TurnChange, WorkbenchTurn } from './types'

const JSX_FILE = /\.(jsx|tsx)$/

// ─── anchors ─────────────────────────────────────────────────────────────────

/** The layers a turn's changes touched, one fingerprint each */
export function anchorsFor(before: Record<string, string>, after: Record<string, string>, changes: readonly TurnChange[]): TurnAnchor[] {
  const out: TurnAnchor[] = []
  for (const change of changes) {
    if (change.kind === 'deleted' || !JSX_FILE.test(change.file)) continue
    try {
      out.push(...layersTouched(before[change.file] ?? '', after[change.file] ?? '', change.file))
    } catch {
      // A file that doesn't parse has no layers to anchor to; the parse check reports it
    }
  }
  return out
}


/** Every anchor that points into `file`, resolved against `source` */
export function resolveFileAnchors(turns: readonly WorkbenchTurn[], file: string, source: string): ResolvedAnchor[] {
  const mine = turns.flatMap(t => (t.anchors ?? []).map((a, index) => ({ t, a, index }))).filter(x => x.a.file === file)
  if (mine.length === 0) return []
  let parsed
  try {
    parsed = parseJsx(source, file)
  } catch {
    return mine.map(({ t, a, index }) => ({ turnId: t.id, index, state: 'orphaned' as const, nodeId: null, tag: a.tag, text: a.text }))
  }
  const index = indexFile(parsed)
  return mine.map(({ t, a, index: i }) => {
    const res = resolveAnchor(a, parsed, { index })
    const base = { turnId: t.id, index: i, tag: a.tag, text: a.text }
    if (res.status === 'exact' || res.status === 'moved') {
      return { ...base, state: a.manual ? 'manual' as const : res.status, nodeId: res.nodeId }
    }
    return { ...base, state: res.status, nodeId: null }
  })
}

/** A fingerprint of the layer I picked, for an anchor I attach by hand */
export function manualAnchor(source: string, file: string, nodeId: string): TurnAnchor {
  return { ...fingerprintNode(parseJsx(source, file), nodeId), manual: true }
}

// ─── jj ─────────────────────────────────────────────────────────────────────

/** jj for a project, when it's set up there and the program runs; null otherwise */
export function projectJj(root: string): Jj | null {
  if (!existsSync(path.join(root, '.jj'))) return null
  const jj = new Jj(root)
  try {
    jj.run(['--version'])
    return jj
  } catch {
    return null
  }
}

/** Before a turn: puts what's in the working copy into its own change, so the turn's doesn't mix */
export function startJjTurn(jj: Jj): void {
  if (!jj.isEmpty('@')) jj.newChange()
}

/** On Keep: the working copy becomes the turn's change, described with its thread trailer */
export function keepJjTurn(jj: Jj, turn: Pick<WorkbenchTurn, 'id' | 'text'>): string {
  const summary = turn.text.split('\n')[0]!.slice(0, 72)
  jj.describe(`Workbench: ${summary}\n\n${THREAD_TRAILER}: ${turn.id}`)
  const rev = jj.current()
  jj.newChange()
  return rev.changeId
}

// ─── kept copies, for reverting without jj ─────────────────────────────────

export interface KeptFiles {
  /** relative path → content before the turn (absent when the turn added it) */
  before: Record<string, string>
  /** relative path → content as kept (absent when the turn deleted it) */
  after: Record<string, string>
}

export async function saveKeptFiles(file: string, kept: KeptFiles): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, gzipSync(Buffer.from(JSON.stringify(kept), 'utf8')))
}

export async function loadKeptFiles(file: string): Promise<KeptFiles> {
  return JSON.parse(gunzipSync(await readFile(file)).toString('utf8')) as KeptFiles
}

export interface RevertResult {
  /** Files put back to how they were before the turn */
  reverted: string[]
  /** Files changed since in the same places, left as they are */
  conflicts: string[]
}

function inRoot(root: string, rel: string): string {
  const abs = path.resolve(root, rel)
  const back = path.relative(root, abs)
  if (back.startsWith('..') || path.isAbsolute(back)) throw new Error(`${rel} is outside the project`)
  return abs
}

/**
 * Takes one kept turn back without jj. Per file: still as the turn left it → the old copy goes
 * back; edited since → the turn's diff is applied in reverse to what's there now, and a file where
 * that doesn't apply is left alone and listed.
 */
export async function revertFiles(root: string, kept: KeptFiles): Promise<RevertResult> {
  const result: RevertResult = { reverted: [], conflicts: [] }
  const files = [...new Set([...Object.keys(kept.before), ...Object.keys(kept.after)])].sort()
  for (const rel of files) {
    const abs = inRoot(root, rel)
    const before = kept.before[rel]
    const after = kept.after[rel]
    let now: string | undefined
    try {
      now = await readFile(abs, 'utf8')
    } catch {
      now = undefined
    }
    if (now === after) {
      if (before === undefined) await rm(abs, { force: true })
      else {
        await mkdir(path.dirname(abs), { recursive: true })
        await writeFile(abs, before, 'utf8')
      }
      result.reverted.push(rel)
      continue
    }
    // Edited since, or gone: undo the turn's own lines if they still apply
    if (now === undefined || before === undefined || after === undefined) {
      result.conflicts.push(rel)
      continue
    }
    // No context lines: only the turn's own lines have to be there, so an edit next to them still reverts
    const reverse = structuredPatch(rel, rel, after, before, undefined, undefined, { context: 0 })
    const undone = applyPatch(now, reverse)
    if (undone === false) {
      result.conflicts.push(rel)
      continue
    }
    await writeFile(abs, undone, 'utf8')
    result.reverted.push(rel)
  }
  return result
}
