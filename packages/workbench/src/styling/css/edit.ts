/**
 * Minimal edits to a stylesheet: change one declaration's value, add one, remove one, or add a
 * rule at the end. Each returns text edits against the sheet as read, written in the file's own
 * layout (one declaration per line, or all on one line for a one-line block) and its own indent.
 */

import type { TextEdit } from '../../edits'
import type { CssBlock, CssDeclaration, CssSheet } from './parse'

/** The effective declaration of a property in a block: the last one, unless an earlier one is !important */
export function effectiveDeclaration(block: CssBlock, property: string): CssDeclaration | undefined {
  const all = block.declarations.filter(d => d.property === property)
  const important = all.filter(d => d.important)
  return important[important.length - 1] ?? all[all.length - 1]
}

/** The leading whitespace of the line holding `offset` */
function lineIndent(text: string, offset: number): string {
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1
  return /^[ \t]*/.exec(text.slice(lineStart))![0]
}

/** The sheet's indent step: from its first indented declaration, else two spaces */
export function indentUnit(sheet: CssSheet): string {
  for (const b of sheet.blocks) {
    if (b.context.length) continue
    const d = b.declarations[0]
    if (!d) continue
    const inner = lineIndent(sheet.text, d.start)
    const outer = lineIndent(sheet.text, b.preludeStart)
    if (inner.length > outer.length && sheet.text.lastIndexOf('\n', d.start) > b.open) return inner.slice(outer.length)
  }
  return '  '
}

function isMultiline(sheet: CssSheet, block: CssBlock): boolean {
  return sheet.text.slice(block.open, block.close).includes('\n')
}

/**
 * Sets `property` in `block` to `value`, or removes it when `value` is null. Returns no edits when
 * nothing would change.
 */
export function planDeclaration(sheet: CssSheet, block: CssBlock, property: string, value: string | null): TextEdit[] {
  const text = sheet.text
  const existing = effectiveDeclaration(block, property)
  if (existing) {
    if (value === null) return [removal(text, existing)]
    if (existing.value === value) return []
    return [{ start: existing.valueStart, end: existing.valueEnd, text: existing.important ? `${value} !important` : value }]
  }
  if (value === null) return []
  const decl = `${property}: ${value};`
  const last = block.declarations.at(-1)
  const missingSemicolon = last !== undefined && text[last.end - 1] !== ';'
  if (isMultiline(sheet, block)) {
    if (last) {
      const indent = lineIndent(text, last.start)
      return [{ start: last.end, end: last.end, text: `${missingSemicolon ? ';' : ''}\n${indent}${decl}` }]
    }
    const indent = lineIndent(text, block.preludeStart) + indentUnit(sheet)
    return [{ start: block.open + 1, end: block.open + 1, text: `\n${indent}${decl}` }]
  }
  if (last) return [{ start: last.end, end: last.end, text: `${missingSemicolon ? ';' : ''} ${decl}` }]
  // An empty one-line block: write it out on its own lines, like the rest of a hand-written sheet
  const outer = lineIndent(text, block.preludeStart)
  return [{ start: block.open, end: block.close + 1, text: `{\n${outer}${indentUnit(sheet)}${decl}\n${outer}}` }]
}

/** Removes a declaration with its line when it has one to itself, else with the space after it */
function removal(text: string, d: CssDeclaration): TextEdit {
  const lineStart = text.lastIndexOf('\n', d.start - 1) + 1
  const lineEndIdx = text.indexOf('\n', d.end)
  const lineEnd = lineEndIdx === -1 ? text.length : lineEndIdx
  const before = text.slice(lineStart, d.start)
  const after = text.slice(d.end, lineEnd)
  if (!before.trim() && !after.trim()) return { start: lineStart, end: Math.min(lineEnd + 1, text.length), text: '' }
  let end = d.end
  while (end < text.length && (text[end] === ' ' || text[end] === '\t')) end++
  return { start: d.start, end, text: '' }
}

/** Adds `.className { … }` at the end of the sheet */
export function planNewRule(sheet: CssSheet, className: string, declarations: Record<string, string>): TextEdit {
  const unit = indentUnit(sheet)
  const body = Object.entries(declarations).map(([p, v]) => `${unit}${p}: ${v};`).join('\n')
  const text = sheet.text
  const trimmedEnd = text.replace(/\s+$/, '').length
  const lead = trimmedEnd === 0 ? '' : '\n\n'
  return { start: trimmedEnd, end: text.length, text: `${lead}.${className} {\n${body}\n}\n` }
}
