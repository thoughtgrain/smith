/**
 * A file on the canvas: read it as IR, render each top-level JSX tree as a frame, compile the
 * CSS those frames need, and write edits back through the code bridge's patch.
 *
 * Everything is confined to the project root. Writes refuse to land on a file that changed on
 * disk since the canvas read it, so an edit made in an editor is never overwritten blind.
 */

import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseJsx } from '../adapters/react-jsx/parse'
import { patchJsx, type PatchOp } from '../adapters/react-jsx/patch'
import { SidecarError } from '../edits'
import type { IRNode } from '../ir/types'
import { collectClasses, enclosingName, renderNode } from '../render/html'
import { compileCanvasCss } from '../render/tailwind-css'
import { loadProjectTheme, type TailwindTheme } from '../styling/tailwind/theme'

export interface CanvasFrame {
  /** The root's IR id */
  rootId: string
  /** The component that returns it, or its tag */
  name: string
  /** Rendered body markup; the renderer wraps it in a srcdoc with its own nonce */
  body: string
}

export interface CanvasDocument {
  file: string
  /** sha256 of the source the canvas read, sent back with edits */
  version: string
  roots: IRNode[]
  frames: CanvasFrame[]
  css: string
  theme: TailwindTheme
  notes: string[]
  /** The project's dependencies aren't installed yet (a new project): the canvas offers Install */
  needsInstall?: boolean
}

export function resolveInRoot(root: string, file: string): string {
  if (typeof file !== 'string' || !file) throw new SidecarError('INVALID_PARAMS', 'A file is required')
  const base = path.resolve(root)
  const abs = path.resolve(base, file)
  const rel = path.relative(base, abs)
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new SidecarError('PATH_OUTSIDE_ROOT', `${file} is outside the project`)
  if (!/\.(jsx|tsx)$/.test(abs)) throw new SidecarError('UNSUPPORTED_FILE', `${file} isn't a JSX or TSX file`)
  return abs
}

export function versionOf(source: string): string {
  return createHash('sha256').update(source).digest('hex')
}

/** Frames are top-level JSX trees, minus tiny ones (a lone `<br />` in a helper isn't a frame) */
export function frameRoots(roots: IRNode[]): IRNode[] {
  const big = roots.filter(r => r.kind !== 'text' && r.kind !== 'expression' && (r.children.length > 0 || r.kind === 'component'))
  return big.length ? big : roots
}

export async function renderDocument(root: string, file: string, source: string, entry?: string): Promise<CanvasDocument> {
  const rel = path.relative(path.resolve(root), resolveInRoot(root, file))
  const parsed = parseJsx(source, rel)
  const frames = frameRoots(parsed.roots).map(r => ({
    rootId: r.id,
    name: enclosingName(source, r.sourceRef.start) ?? r.tag ?? r.id,
    body: renderNode(r, { source }),
  }))
  const { css, notes, needsInstall } = await compileCanvasCss(root, entry, collectClasses(parsed.roots))
  const { theme } = loadProjectTheme(path.resolve(root))
  return { file: rel, version: versionOf(source), roots: parsed.roots, frames, css, theme, notes, ...(needsInstall ? { needsInstall } : {}) }
}

export async function openDocument(root: string, file: string, entry?: string): Promise<CanvasDocument> {
  const abs = resolveInRoot(root, file)
  return renderDocument(root, file, await readFile(abs, 'utf8'), entry)
}

export interface WriteResult {
  document: CanvasDocument
  /** Lines changed, for the edit queue's "Written" line */
  linesChanged: number
}

/**
 * Applies ops to a file and writes it. `version` is what the canvas read; if the file changed
 * since, nothing is written and the caller gets `FILE_CHANGED` with the new document.
 */
export async function writeEdits(root: string, file: string, version: string, ops: readonly PatchOp[], entry?: string): Promise<WriteResult> {
  if (!Array.isArray(ops) || ops.length === 0) throw new SidecarError('INVALID_PARAMS', 'No edits to write')
  return writeSource(root, file, version, (source, rel) => {
    const { theme } = loadProjectTheme(path.resolve(root))
    return patchJsx(source, rel, ops, { theme }).source
  }, entry)
}

/** Lines that differ between two versions of a file, for the edit queue's "Written" line */
export function linesChangedBetween(a: string, b: string): number {
  const before = a.split('\n')
  const after = b.split('\n')
  let changed = Math.abs(after.length - before.length)
  for (let i = 0; i < Math.min(before.length, after.length); i++) if (before[i] !== after[i]) changed++
  return changed
}

/**
 * Reads a file, checks it's still the version the canvas read, and writes what `change` makes of
 * it. The one write path: the code bridge's patch and the edit model's search-and-replace both go
 * through here, so neither can land on a file that changed on disk.
 */
export async function writeSource(
  root: string,
  file: string,
  version: string,
  change: (source: string, rel: string) => string,
  entry?: string,
): Promise<WriteResult> {
  const abs = resolveInRoot(root, file)
  const source = await readFile(abs, 'utf8')
  if (versionOf(source) !== version) {
    throw new SidecarError('FILE_CHANGED', `${file} changed on disk since the canvas read it`)
  }
  const rel = path.relative(path.resolve(root), abs)
  const next = change(source, rel)
  await writeFile(abs, next, 'utf8')
  return { document: await renderDocument(root, file, next, entry), linesChanged: linesChangedBetween(source, next) }
}
