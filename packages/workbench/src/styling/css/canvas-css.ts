/**
 * The CSS a canvas frame needs in a plain CSS project: the project's global stylesheets, in the
 * order it loads them, with their local `@import`s inlined, plus the CSS modules the open file
 * imports.
 *
 * A real build renames CSS module classes so they can't collide; the canvas does the same with a
 * readable scheme of its own (`styles.card` renders as `styles__card`, and `.card` in that module
 * becomes `.styles__card`), so the frame shows exactly what the module styles. `:global(...)`
 * keeps its name, as it does in a build. Remote `@import`s and `url()`s are left out, because a
 * frame never touches the network.
 */

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { ModuleClassRef } from '../../ir/types'
import { parseCss } from './parse'
import type { CssProject } from './project'

export interface CanvasCssResult {
  css: string
  notes: string[]
}

/** The class a module read renders as on the canvas */
export function canvasModuleClass(ref: ModuleClassRef): string {
  return `${ref.binding}__${ref.name}`
}

const LOCAL_CLASS = /\.(-?[_a-zA-Z][\w-]*)/g

/** One selector list from a CSS module, with its local classes renamed for the canvas */
export function scopeSelector(selector: string, binding: string): string {
  return selector
    .split(/(:global\([^)]*\))/)
    .map(part => part.startsWith(':global(') ? part.slice(':global('.length, -1) : part.replace(LOCAL_CLASS, (_m, name: string) => `.${canvasModuleClass({ binding, name })}`))
    .join('')
}

/** A CSS module's text with every rule's selector scoped to `binding` */
export function scopeModule(text: string, binding: string): string {
  const sheet = parseCss(text)
  const edits = sheet.blocks
    .filter(b => b.kind === 'rule')
    .map(b => {
      const raw = text.slice(b.preludeStart, b.open)
      const end = b.preludeStart + raw.trimEnd().length
      return { start: b.preludeStart, end, text: scopeSelector(text.slice(b.preludeStart, end), binding) }
    })
    .sort((a, b) => b.start - a.start)
  let out = text
  for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end)
  return out.replace(/^\s*composes\s*:[^;]*;/gm, '')
}

const IMPORT = /@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?[^;]*;/g

function inline(project: CssProject, rel: string, seen: Set<string>, notes: Set<string>, depth = 0): string {
  if (seen.has(rel) || depth > 8) return ''
  seen.add(rel)
  const abs = path.resolve(project.root, rel)
  if (!existsSync(abs)) {
    notes.add(`${rel} is missing, so the canvas leaves it out.`)
    return ''
  }
  const text = readFileSync(abs, 'utf8')
  return text.replace(IMPORT, (statement, target: string) => {
    if (/^[a-z]+:/i.test(target) || target.startsWith('//')) {
      notes.add('The canvas leaves out stylesheets loaded from the web (like web fonts), since frames never use the network.')
      return ''
    }
    if (!target.startsWith('.') && !target.startsWith('/')) return '' // a package stylesheet: not read yet
    const next = target.startsWith('/') ? target.slice(1) : path.relative(project.root, path.resolve(path.dirname(abs), target))
    if (next.startsWith('..')) return ''
    return inline(project, next, seen, notes, depth + 1) || `/* ${statement.replace(/\*\//g, '')} */`
  })
}

export function buildCanvasCss(project: CssProject, jsxRel: string, cssModules: Record<string, string> = {}): CanvasCssResult {
  const notes = new Set<string>()
  const seen = new Set<string>()
  const parts = project.globalSheets.map(f => inline(project, f, seen, notes))
  for (const [binding, spec] of Object.entries(cssModules)) {
    const file = project.resolveModule(jsxRel, spec)
    if (!file) continue
    const abs = path.resolve(project.root, file)
    if (existsSync(abs)) parts.push(scopeModule(readFileSync(abs, 'utf8'), binding))
  }
  if (!project.globalSheets.length && !Object.keys(cssModules).length) {
    notes.add('I didn\'t find a stylesheet this project loads, so the canvas shows the markup without styles.')
  }
  return { css: parts.filter(Boolean).join('\n'), notes: [...notes] }
}
