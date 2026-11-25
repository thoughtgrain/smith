/**
 * Markdown formatting for Newt's writing column, as pure edits on text and a selection, so the
 * format bar, the keyboard shortcuts and the tests all use the same rules. Each function returns
 * the change to make ({ from, to, insert }) and where the selection goes after it; the editor
 * applies it as one undoable transaction. The file stays plain Markdown: these only add or remove
 * marks, and never touch text outside the lines they act on.
 */

export interface Selection {
  from: number
  to: number
}

export interface FormatEdit {
  changes: Array<{ from: number; to: number; insert: string }>
  selection: Selection
}

export type InlineMark = 'bold' | 'italic' | 'strikethrough' | 'code'

export const INLINE_MARKS: Record<InlineMark, string> = {
  bold: '**',
  italic: '_',
  strikethrough: '~~',
  code: '`',
}

/**
 * Wraps the selection in a mark, or unwraps it when it's already wrapped (marks inside the
 * selection, or just outside it). With nothing selected, inserts the pair with the cursor between.
 */
export function toggleInlineMark(text: string, sel: Selection, mark: InlineMark): FormatEdit {
  const m = INLINE_MARKS[mark]
  const { from, to } = sel
  const inner = text.slice(from, to)
  // Selected text includes the marks
  if (inner.length >= m.length * 2 && inner.startsWith(m) && inner.endsWith(m)) {
    const unwrapped = inner.slice(m.length, inner.length - m.length)
    return { changes: [{ from, to, insert: unwrapped }], selection: { from, to: from + unwrapped.length } }
  }
  // Marks sit just outside the selection
  if (from >= m.length && text.slice(from - m.length, from) === m && text.slice(to, to + m.length) === m) {
    return {
      changes: [{ from: to, to: to + m.length, insert: '' }, { from: from - m.length, to: from, insert: '' }],
      selection: { from: from - m.length, to: to - m.length },
    }
  }
  return {
    changes: [{ from, to, insert: `${m}${inner}${m}` }],
    selection: { from: from + m.length, to: to + m.length },
  }
}

/** `[text](url)`, selecting the url so it can be typed over. A selected URL becomes the target. */
export function insertLink(text: string, sel: Selection): FormatEdit {
  const inner = text.slice(sel.from, sel.to)
  if (/^https?:\/\/\S+$/.test(inner)) {
    const insert = `[](${inner})`
    return { changes: [{ from: sel.from, to: sel.to, insert }], selection: { from: sel.from + 1, to: sel.from + 1 } }
  }
  const label = inner || 'link'
  const insert = `[${label}](url)`
  const urlStart = sel.from + label.length + 3
  return { changes: [{ from: sel.from, to: sel.to, insert }], selection: { from: urlStart, to: urlStart + 3 } }
}

export type BlockStyle = 'body' | 'h1' | 'h2' | 'h3' | 'quote' | 'bullet' | 'number' | 'task'

const BLOCK_PREFIX = /^(\s*)(#{1,6}\s+|>\s?|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)?/

function prefixFor(style: BlockStyle, index: number): string {
  switch (style) {
    case 'h1': return '# '
    case 'h2': return '## '
    case 'h3': return '### '
    case 'quote': return '> '
    case 'bullet': return '- '
    case 'number': return `${index + 1}. `
    case 'task': return '- [ ] '
    case 'body': return ''
  }
}

/** The block style of the line a position is on, for the paragraph-style menu's check mark */
export function blockStyleAt(text: string, pos: number): BlockStyle {
  const start = text.lastIndexOf('\n', pos - 1) + 1
  const line = text.slice(start, text.indexOf('\n', start) === -1 ? text.length : text.indexOf('\n', start))
  const t = line.trimStart()
  if (t.startsWith('### ')) return 'h3'
  if (t.startsWith('## ')) return 'h2'
  if (t.startsWith('# ')) return 'h1'
  if (t.startsWith('>')) return 'quote'
  if (/^[-*+]\s+\[[ xX]\]\s/.test(t)) return 'task'
  if (/^[-*+]\s/.test(t)) return 'bullet'
  if (/^\d+[.)]\s/.test(t)) return 'number'
  return 'body'
}

/**
 * Sets the style of every line the selection touches: replaces whatever block prefix each line
 * has (heading, quote, list, task) with the new one, keeping its indent. Blank lines are left.
 */
export function setBlockStyle(text: string, sel: Selection, style: BlockStyle): FormatEdit {
  const start = text.lastIndexOf('\n', sel.from - 1) + 1
  const endNl = text.indexOf('\n', sel.to)
  const end = endNl === -1 ? text.length : endNl
  const lines = text.slice(start, end).split('\n')
  let index = 0
  let shiftFrom = 0
  let shiftTo = 0
  let offset = start
  const out = lines.map((line, i) => {
    if (!line.trim()) {
      offset += line.length + 1
      return line
    }
    const m = BLOCK_PREFIX.exec(line)!
    const indent = m[1] ?? ''
    const oldPrefix = m[2] ?? ''
    const newPrefix = prefixFor(style, index++)
    const delta = newPrefix.length - oldPrefix.length
    const lineStart = offset
    if (sel.from >= lineStart && i === 0) shiftFrom = delta
    shiftTo += delta
    offset += line.length + 1
    return indent + newPrefix + line.slice(indent.length + oldPrefix.length)
  })
  const insert = out.join('\n')
  return {
    changes: [{ from: start, to: end, insert }],
    selection: { from: Math.max(start, sel.from + shiftFrom), to: Math.max(start, sel.to + shiftTo) },
  }
}

export type InsertBlock = 'codeBlock' | 'table' | 'divider' | 'footnote' | 'image' | 'checklist'

/**
 * Inserts a block on its own lines after the selection's line (a footnote goes at the cursor,
 * with its note at the end of the text), selecting the part to type next.
 */
export function insertBlock(text: string, sel: Selection, block: InsertBlock): FormatEdit {
  if (block === 'footnote') {
    const used = [...text.matchAll(/\[\^(\d+)\]/g)].map(m => Number(m[1]))
    const n = used.length ? Math.max(...used) + 1 : 1
    const ref = `[^${n}]`
    const note = `${text.endsWith('\n') ? '' : '\n'}\n${ref}: `
    return {
      changes: [{ from: sel.to, to: sel.to, insert: ref }, { from: text.length, to: text.length, insert: note }],
      selection: { from: text.length + ref.length + note.length, to: text.length + ref.length + note.length },
    }
  }
  const lineEnd = text.indexOf('\n', sel.to) === -1 ? text.length : text.indexOf('\n', sel.to)
  const lead = lineEnd === 0 || text.slice(0, lineEnd).endsWith('\n\n') ? '' : text.slice(0, lineEnd).trim() ? '\n\n' : '\n'
  const bodies: Record<Exclude<InsertBlock, 'footnote'>, { body: string; select: [number, number] }> = {
    codeBlock: { body: '```\n\n```', select: [4, 4] },
    table: { body: '| Column | Column |\n| --- | --- |\n|  |  |', select: [2, 8] },
    divider: { body: '---', select: [3, 3] },
    image: { body: '![description](path)', select: [2, 13] },
    checklist: { body: '- [ ] ', select: [6, 6] },
  }
  const { body, select } = bodies[block]
  const insert = `${lead}${body}\n`
  const base = lineEnd + lead.length
  return {
    changes: [{ from: lineEnd, to: lineEnd, insert }],
    selection: { from: base + select[0], to: base + select[1] },
  }
}

/** Applies an edit to a string (tests and previews; the editor applies it as a transaction). */
export function applyEdit(text: string, edit: FormatEdit): string {
  const sorted = [...edit.changes].sort((a, b) => b.from - a.from)
  let out = text
  for (const c of sorted) out = out.slice(0, c.from) + c.insert + out.slice(c.to)
  return out
}

// ---------------------------------------------------------------------------
// Links from the @ menu
// ---------------------------------------------------------------------------

/**
 * The path from one library file to another, relative to the first one's folder, with `/`
 * separators: what a Markdown link in `fromDoc` needs to reach `toPath`.
 */
export function relativeLibraryPath(fromDoc: string, toPath: string): string {
  const from = fromDoc.split('/').slice(0, -1)
  const to = toPath.split('/')
  let common = 0
  while (common < from.length && common < to.length - 1 && from[common] === to[common]) common++
  return [...from.slice(common).map(() => '..'), ...to.slice(common)].join('/')
}

/**
 * A Markdown link to another file in the library, as plain text that works in any editor: the
 * label with `[`/`]` escaped, and the destination in angle brackets so spaces need no escaping.
 */
export function libraryLink(label: string, fromDoc: string, toPath: string): string {
  const text = label.replace(/([\\[\]])/g, '\\$1')
  const dest = relativeLibraryPath(fromDoc, toPath).replace(/[<>]/g, encodeURIComponent)
  return `[${text}](<${dest}>)`
}

/** Where a title goes: over the first `# ` heading's text, else in a new heading at the top */
export function titleTarget(text: string): { from: number; to: number; prefix: string; suffix: string } {
  const match = /^# +(.*)$/m.exec(text)
  if (match) {
    const from = match.index + match[0].length - match[1]!.length
    return { from, to: from + match[1]!.length, prefix: '', suffix: '' }
  }
  return { from: 0, to: 0, prefix: '# ', suffix: '\n\n' }
}

/**
 * The edit that gives a draft its `id` (front-matter.ts ensureFrontMatterId), as one insertion
 * that keeps the selection on the same text: the Margin's first comment on a draft.
 */
export function idInsertion(text: string, next: string, sel: Selection): FormatEdit {
  let at = 0
  while (at < text.length && text[at] === next[at]) at++
  const insert = next.slice(at, at + (next.length - text.length))
  const shift = (pos: number) => (pos >= at ? pos + insert.length : pos)
  return { changes: [{ from: at, to: at, insert }], selection: { from: shift(sel.from), to: shift(sel.to) } }
}
