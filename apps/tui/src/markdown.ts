/**
 * Markdown to styled blocks for the terminal: headings, paragraphs, lists, quotes, code and
 * tables, with bold, italics, inline code and links inside them. The full-screen view turns the
 * blocks into Ink elements; the plain view prints them as text (toPlain), so a screen reader
 * hears words rather than markup.
 */

import { marked, type Token, type Tokens } from 'marked'

export type Style = 'strong' | 'em' | 'code' | 'link' | 'del' | 'muted'

export interface Span {
  text: string
  styles: Style[]
}

export type Block =
  | { kind: 'heading'; level: number; spans: Span[] }
  | { kind: 'paragraph'; spans: Span[] }
  | { kind: 'list'; ordered: boolean; start: number; items: Span[][] }
  | { kind: 'quote'; blocks: Block[] }
  | { kind: 'code'; lang?: string; text: string }
  | { kind: 'table'; header: Span[][]; rows: Span[][][] }
  | { kind: 'rule' }

export function parseMarkdown(src: string): Block[] {
  return blocks(marked.lexer(src))
}

function blocks(tokens: Token[]): Block[] {
  const out: Block[] = []
  for (const t of tokens) {
    switch (t.type) {
      case 'heading':
        out.push({ kind: 'heading', level: (t as Tokens.Heading).depth, spans: inline((t as Tokens.Heading).tokens) })
        break
      case 'paragraph':
        out.push({ kind: 'paragraph', spans: inline((t as Tokens.Paragraph).tokens) })
        break
      case 'text': {
        const tt = t as Tokens.Text
        out.push({ kind: 'paragraph', spans: tt.tokens ? inline(tt.tokens) : [{ text: tt.text, styles: [] }] })
        break
      }
      case 'list': {
        const l = t as Tokens.List
        out.push({
          kind: 'list',
          ordered: l.ordered,
          start: typeof l.start === 'number' ? l.start : 1,
          items: l.items.map(item => {
            const spans: Span[] = []
            if (item.task) spans.push({ text: item.checked ? '[done] ' : '[ ] ', styles: ['muted'] })
            for (const b of blocks(item.tokens)) {
              if (spans.length && b.kind !== 'list') spans.push({ text: ' ', styles: [] })
              spans.push(...blockToSpans(b))
            }
            return spans
          }),
        })
        break
      }
      case 'blockquote':
        out.push({ kind: 'quote', blocks: blocks((t as Tokens.Blockquote).tokens) })
        break
      case 'code':
        out.push({ kind: 'code', lang: (t as Tokens.Code).lang || undefined, text: (t as Tokens.Code).text })
        break
      case 'table': {
        const tb = t as Tokens.Table
        out.push({ kind: 'table', header: tb.header.map(c => inline(c.tokens)), rows: tb.rows.map(r => r.map(c => inline(c.tokens))) })
        break
      }
      case 'hr':
        out.push({ kind: 'rule' })
        break
      case 'html':
        out.push({ kind: 'paragraph', spans: [{ text: (t as Tokens.HTML).text.trim(), styles: ['muted'] }] })
        break
      case 'space':
        break
    }
  }
  return out
}

function inline(tokens: Token[] | undefined, styles: Style[] = []): Span[] {
  const out: Span[] = []
  for (const t of tokens ?? []) {
    switch (t.type) {
      case 'strong': out.push(...inline((t as Tokens.Strong).tokens, [...styles, 'strong'])); break
      case 'em': out.push(...inline((t as Tokens.Em).tokens, [...styles, 'em'])); break
      case 'del': out.push(...inline((t as Tokens.Del).tokens, [...styles, 'del'])); break
      case 'codespan': out.push({ text: unescape((t as Tokens.Codespan).text), styles: [...styles, 'code'] }); break
      case 'br': out.push({ text: '\n', styles }); break
      case 'link': {
        const l = t as Tokens.Link
        const label = inline(l.tokens, [...styles, 'link'])
        out.push(...label)
        const labelText = label.map(s => s.text).join('')
        if (l.href && l.href !== labelText) out.push({ text: ` (${l.href})`, styles: [...styles, 'muted'] })
        break
      }
      case 'image': out.push({ text: `[image: ${(t as Tokens.Image).text || (t as Tokens.Image).href}]`, styles: [...styles, 'muted'] }); break
      case 'text': {
        const tt = t as Tokens.Text
        if (tt.tokens?.length) out.push(...inline(tt.tokens, styles))
        else out.push({ text: unescape(tt.text), styles })
        break
      }
      case 'escape': out.push({ text: (t as Tokens.Escape).text, styles }); break
      default: if ('text' in t && typeof t.text === 'string') out.push({ text: unescape(t.text), styles })
    }
  }
  return out
}

function blockToSpans(b: Block): Span[] {
  switch (b.kind) {
    case 'paragraph':
    case 'heading': return b.spans
    case 'code': return [{ text: b.text, styles: ['code'] }]
    case 'list': return b.items.flatMap((item, i) => [{ text: `\n  ${b.ordered ? `${b.start + i}.` : '-'} `, styles: ['muted'] as Style[] }, ...item])
    case 'quote': return b.blocks.flatMap(blockToSpans)
    default: return []
  }
}

/** marked keeps HTML entities in text; the terminal wants the characters. */
function unescape(s: string): string {
  return s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
}

export function spansText(spans: Span[]): string {
  return spans.map(s => s.text).join('')
}

/** Plain text with the structure kept in words and indentation: for the plain view and logs. */
export function toPlain(src: string): string {
  const out: string[] = []
  const walk = (bs: Block[], prefix = '') => {
    for (const b of bs) {
      switch (b.kind) {
        case 'heading': out.push(prefix + spansText(b.spans)); break
        case 'paragraph': out.push(prefix + spansText(b.spans)); break
        case 'list': b.items.forEach((item, i) => out.push(`${prefix}${b.ordered ? `${b.start + i}.` : '-'} ${spansText(item)}`)); break
        case 'quote': walk(b.blocks, `${prefix}> `); break
        case 'code': out.push(`${prefix}Code${b.lang ? ` (${b.lang})` : ''}:`, ...b.text.split('\n').map(l => `${prefix}    ${l}`), `${prefix}End of code.`); break
        case 'table':
          out.push(prefix + b.header.map(spansText).join(' | '))
          for (const r of b.rows) out.push(prefix + r.map(spansText).join(' | '))
          break
        case 'rule': out.push(''); break
      }
    }
  }
  walk(parseMarkdown(src))
  return out.join('\n')
}
