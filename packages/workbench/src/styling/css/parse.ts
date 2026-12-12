/**
 * A small CSS reader that keeps byte offsets, so a declaration can be changed with the smallest
 * possible edit and the rest of the file stays exactly as it was written.
 *
 * It isn't a full CSS parser and doesn't try to be: it finds blocks (rules and at-rules, nested
 * or not), their selectors or preludes, and the declarations directly inside each block, while
 * skipping comments and strings so a `}` in a string or a `;` in a `url()` can't confuse it.
 * Values are kept as the source text. Anything it can't read stays untouched, because edits only
 * ever replace the ranges it found.
 */

export interface CssDeclaration {
  property: string
  /** As written, without `!important` */
  value: string
  important: boolean
  /** Start of the property name */
  start: number
  /** One past the declaration's `;`, or one past the value when the last one has none */
  end: number
  valueStart: number
  valueEnd: number
}

export interface CssBlock {
  kind: 'rule' | 'at-rule'
  /** The selector for a rule, the whole prelude (`@media (min-width: 40rem)`) for an at-rule */
  prelude: string
  preludeStart: number
  /** Offset of `{` */
  open: number
  /** Offset of the matching `}`, or the end of the text when it's missing */
  close: number
  declarations: CssDeclaration[]
  /** Preludes of the blocks this one sits in, outermost first */
  context: string[]
}

export interface CssSheet {
  text: string
  blocks: CssBlock[]
}

/** Skips a comment or string starting at `i`; returns the index after it, or `i` when there's none */
function skipOpaque(text: string, i: number): number {
  const c = text[i]
  if (c === '/' && text[i + 1] === '*') {
    const end = text.indexOf('*/', i + 2)
    return end === -1 ? text.length : end + 2
  }
  if (c === '"' || c === "'") {
    let j = i + 1
    while (j < text.length && text[j] !== c) {
      if (text[j] === '\\') j++
      else if (text[j] === '\n') break
      j++
    }
    return Math.min(j + 1, text.length)
  }
  return i
}

/** The text with comments blanked to spaces (offsets kept), for reading preludes and values */
function withoutComments(text: string, start: number, end: number): string {
  let out = ''
  let i = start
  while (i < end) {
    const next = skipOpaque(text, i)
    if (next !== i && text[i] === '/') {
      out += ' '.repeat(Math.min(next, end) - i)
      i = next
    } else if (next !== i) {
      out += text.slice(i, Math.min(next, end))
      i = next
    } else {
      out += text[i]
      i++
    }
  }
  return out
}

export function parseCss(text: string): CssSheet {
  const blocks: CssBlock[] = []
  const stack: CssBlock[] = []
  /** Where the current statement (a prelude or a declaration) began */
  let segmentStart = 0
  let parens = 0
  let i = 0
  while (i < text.length) {
    const skipped = skipOpaque(text, i)
    if (skipped !== i) {
      i = skipped
      continue
    }
    const c = text[i]
    if (c === '(') parens++
    else if (c === ')') parens = Math.max(0, parens - 1)
    else if (parens === 0 && c === '{') {
      const raw = text.slice(segmentStart, i)
      const lead = raw.length - raw.trimStart().length
      const prelude = withoutComments(text, segmentStart, i).trim().replace(/\s+/g, ' ')
      const block: CssBlock = {
        kind: prelude.startsWith('@') ? 'at-rule' : 'rule',
        prelude,
        preludeStart: segmentStart + lead,
        open: i,
        close: text.length,
        declarations: [],
        context: stack.map(b => b.prelude),
      }
      blocks.push(block)
      stack.push(block)
      segmentStart = i + 1
    } else if (parens === 0 && c === '}') {
      const block = stack.pop()
      if (block) {
        block.close = i
        block.declarations = readDeclarations(text, block.open + 1, i)
      }
      segmentStart = i + 1
    } else if (parens === 0 && c === ';') {
      segmentStart = i + 1
    }
    i++
  }
  for (const open of stack) open.declarations = readDeclarations(text, open.open + 1, text.length)
  return { text, blocks }
}

/** Declarations directly inside `[start, end)`, skipping nested blocks */
function readDeclarations(text: string, start: number, end: number): CssDeclaration[] {
  const out: CssDeclaration[] = []
  let segStart = start
  let depth = 0
  let parens = 0
  let i = start
  const flush = (segEnd: number, withSemicolon: boolean) => {
    const decl = readDeclaration(text, segStart, segEnd, withSemicolon)
    if (decl) out.push(decl)
  }
  while (i < end) {
    const skipped = skipOpaque(text, i)
    if (skipped !== i) {
      i = skipped
      continue
    }
    const c = text[i]
    if (c === '(') parens++
    else if (c === ')') parens = Math.max(0, parens - 1)
    else if (parens === 0 && c === '{') {
      depth++
    } else if (parens === 0 && c === '}') {
      depth--
      if (depth === 0) segStart = i + 1
    } else if (depth === 0 && parens === 0 && c === ';') {
      flush(i, true)
      segStart = i + 1
    }
    i++
  }
  if (depth === 0) flush(end, false)
  return out
}

function readDeclaration(text: string, start: number, end: number, withSemicolon: boolean): CssDeclaration | null {
  const clean = withoutComments(text, start, end)
  const colon = clean.indexOf(':')
  if (colon === -1) return null
  const property = clean.slice(0, colon).trim()
  if (!/^(--[\w-]+|-?[a-zA-Z][\w-]*)$/.test(property)) return null
  const nameStart = start + clean.indexOf(property)
  let valueStart = start + colon + 1
  while (valueStart < end && /\s/.test(text[valueStart]!)) valueStart++
  let valueEnd = end
  while (valueEnd > valueStart && /\s/.test(text[valueEnd - 1]!)) valueEnd--
  let value = withoutComments(text, valueStart, valueEnd).trim()
  let important = false
  const bang = /\s*!\s*important\s*$/i.exec(value)
  if (bang) {
    important = true
    value = value.slice(0, bang.index).trim()
  }
  return { property, value, important, start: nameStart, end: withSemicolon ? end + 1 : valueEnd, valueStart, valueEnd }
}

/**
 * The class name a selector names on its own, like `.card`, or null for anything more (`.card a`,
 * `.card:hover`, `a.card`, `.card, .tile`). Only such a rule is a layer's own rule: changing it
 * changes that class and nothing else.
 */
export function simpleClassSelector(selector: string): string | null {
  const m = /^\.(-?[_a-zA-Z][\w-]*)$/.exec(selector.trim())
  return m ? m[1]! : null
}

/** The top-level rules of a sheet that name exactly one class, by class name, first one kept */
export function simpleClassRules(sheet: CssSheet): Map<string, CssBlock> {
  const out = new Map<string, CssBlock>()
  for (const b of sheet.blocks) {
    if (b.kind !== 'rule' || b.context.length) continue
    const name = simpleClassSelector(b.prelude)
    if (name && !out.has(name)) out.set(name, b)
  }
  return out
}
