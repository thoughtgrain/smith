/**
 * Text measurement for Draw. The core only knows text as characters; wrapping and auto sizing need
 * real font metrics, which only the renderer has (canvas `measureText`, with the fonts on this Mac).
 *
 * - auto-width: one line per new line; the box grows to the longest line.
 * - auto-height: wraps at the box's width; the box grows to the lines.
 * - fixed: wraps at the width; the box keeps its size and the text may overflow it.
 */

import { casedText, type TextNode } from '@craft-agent/draw'

let ctx: CanvasRenderingContext2D | null = null

function context(): CanvasRenderingContext2D | null {
  if (!ctx && typeof document !== 'undefined') ctx = document.createElement('canvas').getContext('2d')
  return ctx
}

export function cssFont(node: Pick<TextNode, 'fontFamily' | 'fontSize' | 'fontWeight' | 'italic'>): string {
  const family = /^[\w -]+$/.test(node.fontFamily) ? `"${node.fontFamily}"` : 'sans-serif'
  return `${node.italic ? 'italic ' : ''}${node.fontWeight} ${node.fontSize}px ${family}, sans-serif`
}

type Measurable = Pick<TextNode, 'fontFamily' | 'fontSize' | 'fontWeight' | 'italic' | 'letterSpacing' | 'textCase'>

export function measure(node: Measurable, text: string): number {
  const c = context()
  if (!c) return text.length * node.fontSize * 0.55
  c.font = cssFont(node)
  // Small caps draw lower-case letters as smaller capitals, which changes their width
  c.fontVariantCaps = node.textCase === 'small-caps' ? 'small-caps' : 'normal'
  return c.measureText(text).width + Math.max(0, text.length - 1) * node.letterSpacing
}

/** Greedy word wrap; a word longer than the line breaks by character */
function wrap(node: Measurable, paragraph: string, width: number): string[] {
  if (!paragraph) return ['']
  const words = paragraph.split(/(\s+)/)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const candidate = line + word
    if (!line || measure(node, candidate.trimEnd()) <= width) {
      line = candidate
      continue
    }
    lines.push(line.trimEnd())
    line = word.trimStart()
    while (line && measure(node, line) > width && line.length > 1) {
      let cut = line.length - 1
      while (cut > 1 && measure(node, line.slice(0, cut)) > width) cut--
      lines.push(line.slice(0, cut))
      line = line.slice(cut)
    }
  }
  lines.push(line.trimEnd())
  return lines
}

export interface TextLayout {
  lines: string[]
  width: number
  height: number
}

/** Lines are measured and drawn in the case the layer shows, so upper case wraps where it's wider */
export function layoutText(node: TextNode): TextLayout {
  const paragraphs = casedText(node.text, node.textCase).split('\n')
  const step = node.fontSize * node.lineHeight
  if (node.sizing === 'auto-width') {
    const width = Math.ceil(Math.max(1, ...paragraphs.map(p => measure(node, p))))
    return { lines: paragraphs, width, height: Math.ceil(paragraphs.length * step) }
  }
  const lines = paragraphs.flatMap(p => wrap(node, p, Math.max(1, node.width)))
  return { lines, width: node.width, height: node.sizing === 'auto-height' ? Math.ceil(lines.length * step) : node.height }
}

/** The size props a text layer should have after its text or font changed, if they differ */
export function fittedSize(node: TextNode): { width: number; height: number } | null {
  if (node.sizing === 'fixed') return null
  const { width, height } = layoutText(node)
  return width !== node.width || height !== node.height ? { width, height } : null
}
