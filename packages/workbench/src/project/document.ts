/**
 * A file on the canvas: read it as IR, render each top-level JSX tree as a frame, build the CSS
 * those frames need with the project's styling adapter (styling/index.ts), and write edits back:
 * markup through the code bridge's patch, style changes through the adapter (a class edit for
 * Tailwind, a declaration in the layer's own rule for plain CSS).
 *
 * Everything is confined to the project root. Writes refuse to land on a file that changed on
 * disk since the canvas read it, so an edit made in an editor is never overwritten blind.
 */

import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseJsx } from '../adapters/react-jsx/parse'
import { patchJsx, type PatchOp } from '../adapters/react-jsx/patch'
import { SidecarError } from '../edits'
import type { IRNode } from '../ir/types'
import { collectClasses, enclosingName, renderNode } from '../render/html'
import { compileCanvasCss } from '../styling/tailwind/canvas-css'
import { loadProjectTheme, type TailwindTheme } from '../styling/tailwind/theme'
import type { StylingContext, StylingKind } from '../styling'
import { CssProject, type NodeCssState } from '../styling/css/project'
import { buildCanvasCss, canvasModuleClass } from '../styling/css/canvas-css'
import type { CssToken } from '../styling/css/tokens'
import { isDeclarationOp, planCssWrite, type DeclarationOp } from '../styling/css/write'

/** Everything the edit queue can write: markup ops, and plain CSS declarations */
export type WorkbenchOp = PatchOp | DeclarationOp

/** Plain CSS with no stylesheets yet: what a caller without a scan gets */
const NO_STYLING: StylingContext = { kind: 'css', sheets: [] }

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
  /** How the project is styled, so the inspector uses the matching controls */
  styling: StylingKind
  /** Tailwind: the project's `@theme` names per scale (empty for plain CSS) */
  theme: TailwindTheme
  /** Plain CSS: the project's custom properties, sorted into kinds */
  tokens: CssToken[]
  /** Plain CSS: each element's own rule and what it declares, by IR id */
  nodeStyles: Record<string, NodeCssState>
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

function walk(nodes: IRNode[], visit: (n: IRNode) => void): void {
  for (const n of nodes) {
    visit(n)
    walk(n.children, visit)
  }
}

export async function renderDocument(root: string, file: string, source: string, styling: StylingContext = NO_STYLING): Promise<CanvasDocument> {
  const rel = path.relative(path.resolve(root), resolveInRoot(root, file))
  const parsed = parseJsx(source, rel)
  const frames = frameRoots(parsed.roots).map(r => ({
    rootId: r.id,
    name: enclosingName(source, r.sourceRef.start) ?? r.tag ?? r.id,
    body: renderNode(r, { source, moduleClass: canvasModuleClass }),
  }))
  const version = versionOf(source)
  if (styling.kind === 'tailwind') {
    const { css, notes, needsInstall } = await compileCanvasCss(root, styling.entry, collectClasses(parsed.roots))
    const { theme } = loadProjectTheme(path.resolve(root))
    return {
      file: rel, version, roots: parsed.roots, frames, css, styling: 'tailwind', theme, tokens: [], nodeStyles: {}, notes,
      ...(needsInstall ? { needsInstall } : {}),
    }
  }
  const project = new CssProject(root, styling.sheets)
  const modules = parsed.cssModules ?? {}
  const { css, notes } = buildCanvasCss(project, rel, modules)
  const nodeStyles: Record<string, NodeCssState> = {}
  walk(parsed.roots, n => {
    if (n.kind === 'element' || n.kind === 'component') nodeStyles[n.id] = project.stateOf(n, rel, modules, source)
  })
  const needsInstall = await dependenciesMissing(root)
  return {
    file: rel, version, roots: parsed.roots, frames, css, styling: 'css', theme: {}, tokens: project.tokens(), nodeStyles, notes,
    ...(needsInstall ? { needsInstall } : {}),
  }
}

/** A project that lists dependencies but has no node_modules yet (a new one): the canvas offers Install */
async function dependenciesMissing(root: string): Promise<boolean> {
  try {
    const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')) as { dependencies?: object; devDependencies?: object }
    const listed = Object.keys(pkg.dependencies ?? {}).length + Object.keys(pkg.devDependencies ?? {}).length
    return listed > 0 && !existsSync(path.join(root, 'node_modules'))
  } catch {
    return false
  }
}

export async function openDocument(root: string, file: string, styling?: StylingContext): Promise<CanvasDocument> {
  const abs = resolveInRoot(root, file)
  return renderDocument(root, file, await readFile(abs, 'utf8'), styling)
}

export interface WriteResult {
  document: CanvasDocument
  /** Lines changed, for the edit queue's "Written" line */
  linesChanged: number
}

/**
 * Applies ops to a file and writes it. `version` is what the canvas read; if the file changed
 * since, nothing is written and the caller gets `FILE_CHANGED` with the new document.
 *
 * Markup ops go through the code bridge's patch; plain CSS declarations then go to their rules,
 * which can add a stylesheet and a className to the file. Stylesheets are written first, so the
 * file never imports one that isn't there.
 */
export async function writeEdits(root: string, file: string, version: string, ops: readonly WorkbenchOp[], styling: StylingContext = NO_STYLING): Promise<WriteResult> {
  if (!Array.isArray(ops) || ops.length === 0) throw new SidecarError('INVALID_PARAMS', 'No edits to write')
  const markup = ops.filter((op): op is PatchOp => !isDeclarationOp(op))
  const declarations = ops.filter(isDeclarationOp)
  if (declarations.length && styling.kind !== 'css') {
    throw new SidecarError('INVALID_PARAMS', 'This project is styled with Tailwind; style changes are class edits')
  }
  let sheets = new Map<string, string>()
  let sheetLines = 0
  const result = await writeSource(root, file, version, (source, rel) => {
    let next = source
    if (markup.length) {
      const { theme } = loadProjectTheme(path.resolve(root))
      next = patchJsx(next, rel, markup, { theme }).source
    }
    if (declarations.length && styling.kind === 'css') {
      const plan = planCssWrite(new CssProject(root, styling.sheets), rel, next, declarations)
      next = plan.source
      sheets = plan.sheets
    }
    return next
  }, styling, async () => {
    for (const [rel, text] of sheets) {
      const abs = path.resolve(root, rel)
      const back = path.relative(path.resolve(root), abs)
      if (back.startsWith('..') || path.isAbsolute(back) || !abs.endsWith('.css')) throw new SidecarError('PATH_OUTSIDE_ROOT', `${rel} is outside the project`)
      const before = await readFile(abs, 'utf8').catch(() => '')
      sheetLines += linesChangedBetween(before, text)
      await mkdir(path.dirname(abs), { recursive: true })
      await writeFile(abs, text, 'utf8')
    }
  })
  return { ...result, linesChanged: result.linesChanged + sheetLines }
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
  styling?: StylingContext,
  /** Runs after `change` and before the file is written: other files the change needs */
  before?: () => Promise<void>,
): Promise<WriteResult> {
  const abs = resolveInRoot(root, file)
  const source = await readFile(abs, 'utf8')
  if (versionOf(source) !== version) {
    throw new SidecarError('FILE_CHANGED', `${file} changed on disk since the canvas read it`)
  }
  const rel = path.relative(path.resolve(root), abs)
  const next = change(source, rel)
  if (before) await before()
  if (next !== source) await writeFile(abs, next, 'utf8')
  return { document: await renderDocument(root, file, next, styling), linesChanged: linesChangedBetween(source, next) }
}
