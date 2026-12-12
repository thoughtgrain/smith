/**
 * Renders IR to static HTML for a canvas frame. Every element carries `data-wb-id`, so the
 * frame's runtime can measure it and the overlay can select it.
 *
 * This is the Phase 1 renderer: elements render as themselves with their classes, inline styles
 * and static attributes. What needs the project's code to run (component instances, expressions)
 * renders as a stand-in that keeps the layout honest:
 *   - a component instance renders its children, or a labelled box when it has none;
 *   - an expression shows its source (`object.description`) unless it holds JSX, which renders;
 *   - an image whose `src` is an expression gets a neutral placeholder of the same box.
 * Rendering components with the project's own bundler is Phase 4.
 *
 * Event handlers never render, and URLs are limited to safe schemes; the frame's CSP blocks the
 * network anyway, but markup shouldn't even ask.
 */

import type { IRNode, ModuleClassRef, PropValue } from '../ir/types'

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
/** Never rendered: they'd run code, load something, or escape the frame */
const BLOCKED_TAGS = new Set(['script', 'iframe', 'object', 'embed', 'frame', 'frameset', 'base', 'meta', 'link'])
const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'poster', 'srcset', 'xlink:href'])
/** JSX names that differ from their HTML attribute */
const ATTR_NAMES: Record<string, string> = { htmlFor: 'for', className: 'class', tabIndex: 'tabindex', readOnly: 'readonly', colSpan: 'colspan', rowSpan: 'rowspan' }

/** A gray box that keeps an image's layout without loading anything */
export const PLACEHOLDER_IMAGE =
  "data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='4' height='3'%3E%3Crect width='4' height='3' fill='%23b8b3a8'/%3E%3C/svg%3E"

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

function isSafeUrl(url: string): boolean {
  const trimmed = url.trim().toLowerCase()
  if (trimmed.startsWith('data:image/') || trimmed.startsWith('#') || trimmed.startsWith('/') || trimmed.startsWith('./') || trimmed.startsWith('../')) return true
  if (/^(https?|mailto|tel):/.test(trimmed)) return true
  return !/^[a-z][a-z0-9+.-]*:/.test(trimmed)
}

/** `fontSize` → `font-size`, keeping custom properties as they are */
function cssName(key: string): string {
  return key.startsWith('--') ? key : key.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)
}

const UNITLESS = new Set(['opacity', 'zIndex', 'fontWeight', 'lineHeight', 'flex', 'flexGrow', 'flexShrink', 'order', 'zoom'])

function styleText(style: Record<string, PropValue>): string {
  const parts: string[] = []
  for (const [key, value] of Object.entries(style)) {
    if (value.kind === 'string') parts.push(`${cssName(key)}:${value.value}`)
    else if (value.kind === 'number') parts.push(`${cssName(key)}:${value.value}${UNITLESS.has(key) || value.value === 0 ? '' : 'px'}`)
  }
  return parts.join(';')
}

export interface RenderOptions {
  /** The file's source, so expressions can show what they say */
  source?: string
  /** The class a CSS module read (`styles.card`) renders as; matches the canvas CSS's scoping */
  moduleClass?: (ref: ModuleClassRef) => string
}

function expressionText(node: IRNode, source?: string): string {
  if (!source) return '{…}'
  const raw = source.slice(node.sourceRef.start, node.sourceRef.end).replace(/^\{\s*|\s*\}$/g, '').replace(/\s+/g, ' ')
  return raw.length > 60 ? `${raw.slice(0, 59)}…` : raw || '{…}'
}

function attrs(node: IRNode, opts: RenderOptions = {}): string {
  const out: string[] = [`data-wb-id="${escapeHtml(node.id)}"`]
  const classes = [...node.classes, ...(opts.moduleClass ? (node.moduleClasses ?? []).filter(r => !r.sometimes).map(opts.moduleClass) : [])]
  if (classes.length) out.push(`class="${escapeHtml(classes.join(' '))}"`)
  const style = styleText(node.style)
  if (style) out.push(`style="${escapeHtml(style)}"`)
  for (const [key, value] of Object.entries(node.props)) {
    if (/^on[A-Z]/.test(key) || key === 'ref' || key === 'dangerouslySetInnerHTML' || key.startsWith('{')) continue
    const name = ATTR_NAMES[key] ?? key
    if (!/^[A-Za-z_:][-A-Za-z0-9_:.]*$/.test(name)) continue
    if (value.kind === 'boolean') {
      if (value.value) out.push(name)
      else if (name.startsWith('aria-')) out.push(`${name}="false"`)
      continue
    }
    if (value.kind === 'expression') {
      if (node.tag === 'img' && name === 'src') out.push(`src="${PLACEHOLDER_IMAGE}"`)
      continue
    }
    const text = String(value.value)
    if (URL_ATTRS.has(name.toLowerCase()) && !isSafeUrl(text)) continue
    out.push(`${name}="${escapeHtml(text)}"`)
  }
  if (node.tag === 'img' && !('src' in node.props)) out.push(`src="${PLACEHOLDER_IMAGE}"`)
  return out.join(' ')
}

export function renderNode(node: IRNode, opts: RenderOptions = {}): string {
  switch (node.kind) {
    case 'text':
      return escapeHtml(node.text ?? '')
    case 'expression': {
      if (node.children.length) return node.children.map(c => renderNode(c, opts)).join('')
      return `<span data-wb-expr>${escapeHtml(expressionText(node, opts.source))}</span>`
    }
    case 'fragment':
      return node.children.map(c => renderNode(c, opts)).join('')
    case 'component': {
      const inner = node.children.map(c => renderNode(c, opts)).join('')
      const name = escapeHtml(node.tag ?? 'Component')
      if (!inner) return `<div ${attrs(node, opts)} data-wb-component="${name}" data-wb-component-empty>${name}</div>`
      return `<div ${attrs(node, opts)} data-wb-component="${name}">${inner}</div>`
    }
    case 'element': {
      const tag = (node.tag ?? 'div').toLowerCase()
      if (BLOCKED_TAGS.has(tag) || !/^[a-z][a-z0-9-]*$/.test(tag)) return ''
      if (VOID.has(tag)) return `<${tag} ${attrs(node, opts)}>`
      return `<${tag} ${attrs(node, opts)}>${node.children.map(c => renderNode(c, opts)).join('')}</${tag}>`
    }
  }
}

/** Every class used anywhere under these nodes, for compiling the frame's CSS */
export function collectClasses(nodes: readonly IRNode[], into = new Set<string>()): Set<string> {
  for (const node of nodes) {
    for (const c of node.classes) into.add(c)
    collectClasses(node.children, into)
  }
  return into
}

/**
 * The name a frame shows: the component that returns this JSX (`CollectionCard`), found by
 * looking back from the root for the nearest function or const declaration.
 */
export function enclosingName(source: string, start: number): string | null {
  const before = source.slice(Math.max(0, start - 4000), start)
  const re = /(?:function\s+([A-Z][A-Za-z0-9_]*)|(?:const|let|var)\s+([A-Z][A-Za-z0-9_]*)\s*(?::[^=]+)?=)/g
  let name: string | null = null
  for (let m = re.exec(before); m; m = re.exec(before)) name = m[1] ?? m[2] ?? name
  return name
}
