/**
 * The browser round trip (docs/workbench/plan.md → The browser, step 7): I pick an element on the
 * project's running page, and Workbench finds the layer in the source that rendered it, opens that
 * file on the canvas and selects it. An edit there is written to the file, and the dev server's
 * hot reload shows it in the browser.
 *
 * Three parts, all pure strings and functions so they can be tested without a browser:
 *   PICKER_SCRIPT   installed in the page: outlines what's under the pointer, and on click keeps a
 *                   description of the element instead of following it (Escape cancels)
 *   READ_PICK       read back by Workbench: the pick, once there is one
 *   matchCapture    the description against the project's files: the layer that fits best
 *
 * The page is the project's code and anything it loads, so a pick is untrusted: `parseCapture`
 * bounds every field before it's used, and nothing in it is ever run or rendered as markup.
 */

import { parseJsx } from '../adapters/react-jsx/parse'
import { walk } from '../anchors/fingerprint'
import type { IRNode } from '../ir/types'

/** A picked element, as the page described it */
export interface CapturedElement {
  tag: string
  classes: string[]
  /** Its own text (not its children's), whitespace collapsed */
  text: string
  /** A few identifying attributes: id, role, aria-label, href, type, name, placeholder, alt */
  attrs: Record<string, string>
  /** Tag names from just under <body> down to its parent */
  ancestry: string[]
}

export type PickState =
  | { status: 'none' }
  | { status: 'waiting' }
  | { status: 'cancelled' }
  | { status: 'picked'; element: CapturedElement }

const ATTRS = ['id', 'role', 'aria-label', 'href', 'type', 'name', 'placeholder', 'alt'] as const

/**
 * Installed into the page with the browser pane's evaluate. Idempotent: a second install replaces
 * the first. Draws one outline element on top of the page (pointer-events: none), and takes the
 * next click in the capture phase so the page never sees it.
 */
export const PICKER_SCRIPT = `(() => {
  const KEY = '__workbenchPick';
  if (window[KEY + 'Stop']) window[KEY + 'Stop']();
  window[KEY] = { status: 'waiting' };
  const box = document.createElement('div');
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #7c5cff;background:rgba(124,92,255,.12);border-radius:2px;transition:all 40ms linear;display:none';
  document.documentElement.appendChild(box);
  const ATTRS = ${JSON.stringify(ATTRS)};
  const describe = (el) => {
    const own = Array.from(el.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent).join(' ').replace(/\\s+/g, ' ').trim();
    const attrs = {};
    for (const a of ATTRS) { const v = el.getAttribute(a); if (v != null) attrs[a] = v.slice(0, 200); }
    const ancestry = [];
    for (let p = el.parentElement; p && p !== document.body && ancestry.length < 24; p = p.parentElement) ancestry.unshift(p.tagName.toLowerCase());
    const cls = typeof el.className === 'string' ? el.className : (el.getAttribute('class') || '');
    return { tag: el.tagName.toLowerCase(), classes: cls.split(/\\s+/).filter(Boolean).slice(0, 200), text: own.slice(0, 500), attrs, ancestry };
  };
  const over = (e) => {
    const el = e.target;
    if (!(el instanceof Element)) return;
    const r = el.getBoundingClientRect();
    box.style.display = 'block';
    box.style.left = r.left + 'px'; box.style.top = r.top + 'px';
    box.style.width = r.width + 'px'; box.style.height = r.height + 'px';
  };
  const click = (e) => {
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    if (e.target instanceof Element) window[KEY] = { status: 'picked', element: describe(e.target) };
    stop();
  };
  const key = (e) => { if (e.key === 'Escape') { window[KEY] = { status: 'cancelled' }; stop(); } };
  const block = (e) => { e.preventDefault(); e.stopPropagation(); };
  const stop = () => {
    document.removeEventListener('mouseover', over, true);
    document.removeEventListener('click', click, true);
    document.removeEventListener('mousedown', block, true);
    document.removeEventListener('mouseup', block, true);
    document.removeEventListener('keydown', key, true);
    box.remove();
    window[KEY + 'Stop'] = null;
  };
  document.addEventListener('mouseover', over, true);
  document.addEventListener('click', click, true);
  document.addEventListener('mousedown', block, true);
  document.addEventListener('mouseup', block, true);
  document.addEventListener('keydown', key, true);
  window[KEY + 'Stop'] = stop;
  return true;
})()`

/** Read back by Workbench: the pick state, as JSON. A pick is read once, then cleared */
export const READ_PICK = `(() => {
  const s = window.__workbenchPick || { status: 'none' };
  if (s.status === 'picked' || s.status === 'cancelled') window.__workbenchPick = { status: 'none' };
  return JSON.stringify(s);
})()`

/** Stops picking without a pick (the canvas asked to cancel) */
export const STOP_PICK = `(() => { if (window.__workbenchPickStop) window.__workbenchPickStop(); window.__workbenchPick = { status: 'none' }; return true })()`

const TAG = /^[a-z][a-z0-9-]{0,40}$/
const CLASS = /^[^\s"'<>`]{1,200}$/

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.slice(0, max) : ''
}

/** Bounds and checks what the page sent back. Anything malformed is no pick */
export function parseCapture(raw: unknown): PickState {
  let value: unknown = raw
  if (typeof raw === 'string') {
    if (raw.length > 100_000) return { status: 'none' }
    try {
      value = JSON.parse(raw)
    } catch {
      return { status: 'none' }
    }
  }
  const v = value as { status?: unknown; element?: Record<string, unknown> }
  if (v?.status === 'waiting' || v?.status === 'cancelled') return { status: v.status }
  if (v?.status !== 'picked' || !v.element || typeof v.element !== 'object') return { status: 'none' }
  const e = v.element
  const tag = str(e.tag, 41).toLowerCase()
  if (!TAG.test(tag)) return { status: 'none' }
  const classes = Array.isArray(e.classes) ? e.classes.filter((c): c is string => typeof c === 'string' && CLASS.test(c)).slice(0, 200) : []
  const attrs: Record<string, string> = {}
  const rawAttrs = (e.attrs ?? {}) as Record<string, unknown>
  for (const a of ATTRS) if (typeof rawAttrs[a] === 'string') attrs[a] = (rawAttrs[a] as string).slice(0, 200)
  const ancestry = Array.isArray(e.ancestry) ? e.ancestry.filter((t): t is string => typeof t === 'string' && TAG.test(t)).slice(-24) : []
  return { status: 'picked', element: { tag, classes, text: str(e.text, 500).replace(/\s+/g, ' ').trim(), attrs, ancestry } }
}

// ─── matching ───────────────────────────────────────────────────────────────

export interface CaptureMatch {
  file: string
  nodeId: string
  line: number
  score: number
}

export interface CaptureResult {
  /** The layer, when one fits clearly better than the rest */
  best: CaptureMatch | null
  /** The closest few, best first, so I can pick when it's a close call */
  candidates: CaptureMatch[]
}

/** Below this nothing counts as a match */
export const CAPTURE_THRESHOLD = 5
/** The lead the best needs over the next to be picked without asking */
export const CAPTURE_MARGIN = 0.75

function words(s: string): string[] {
  return s.toLowerCase().split(/\W+/).filter(Boolean)
}

function overlap(a: readonly string[], b: readonly string[]): number {
  if (!a.length && !b.length) return 1
  const sb = new Set(b)
  const sa = new Set(a)
  let inter = 0
  for (const x of sa) if (sb.has(x)) inter++
  return inter / (sa.size + sb.size - inter)
}

function ownText(node: IRNode): string {
  return node.children.filter(c => c.kind === 'text').map(c => c.text ?? '').join(' ').replace(/\s+/g, ' ').trim()
}

function staticProp(node: IRNode, name: string): string | undefined {
  const p = node.props[name]
  return p?.kind === 'string' ? p.value : p?.kind === 'number' || p?.kind === 'boolean' ? String(p.value) : undefined
}

/** How well one source layer explains the picked element, and whether there's real evidence */
function scoreNode(el: CapturedElement, node: IRNode, ancestry: readonly string[]): { score: number; evidence: boolean } {
  let score = 0
  let evidence = false
  if ((node.tag ?? '').toLowerCase() === el.tag) score += 3
  // The page's classes can hold more than the source's (cn, variants), so measure how much of the
  // source's static classes the element carries
  // CSS module classes reach the page renamed by the build (`_card_x7f2a`, `Card_card__x7f2a`), so
  // a page class counts for `styles.card` when it holds `card` between underscores or at an end
  const modular = (node.moduleClasses ?? []).filter(r => !r.sometimes)
  const expected = node.classes.length + modular.length
  if (expected) {
    const have = new Set(el.classes)
    const renamed = (local: string) => {
      const re = new RegExp(`(^|_)${local.replace(/[^\w-]/g, '')}(_|$)`)
      return el.classes.some(c => re.test(c))
    }
    const carried = (node.classes.filter(c => have.has(c)).length + modular.filter(r => renamed(r.name)).length) / expected
    score += 3 * carried
    if (carried >= 0.6) evidence = true
  } else if (!el.classes.length) {
    score += 0.5
  }
  const text = ownText(node)
  if (text || el.text) {
    const t = text === el.text ? 1 : overlap(words(text), words(el.text))
    score += 3 * t
    if (text && t >= 0.6) evidence = true
  }
  let attrHits = 0
  let attrTotal = 0
  for (const [name, value] of Object.entries(el.attrs)) {
    const mine = staticProp(node, name === 'class' ? 'className' : name)
    if (mine === undefined) continue
    attrTotal++
    if (mine === value) attrHits++
  }
  if (attrTotal) {
    score += 2 * (attrHits / attrTotal)
    if (attrHits && (el.attrs.id || el.attrs['aria-label'])) evidence = true
  }
  // The source's ancestry within its file should appear, in order, at the end of the page's
  const tail = el.ancestry.slice(-ancestry.length)
  let inOrder = 0
  for (let i = 0, j = 0; i < ancestry.length && j < tail.length; j++) if (ancestry[i]!.toLowerCase() === tail[j]) { inOrder++; i++ }
  score += ancestry.length ? inOrder / ancestry.length : 0.5
  return { score: Math.round(score * 100) / 100, evidence }
}

/** The picked element against the project's files (JSX/TSX sources) */
export function matchCapture(el: CapturedElement, files: ReadonlyArray<{ file: string; source: string }>): CaptureResult {
  const all: CaptureMatch[] = []
  for (const { file, source } of files) {
    let parsed
    try {
      parsed = parseJsx(source, file)
    } catch {
      continue
    }
    for (const w of walk(parsed)) {
      if (w.node.kind !== 'element') continue
      const { score, evidence } = scoreNode(el, w.node, w.ancestry)
      if (evidence && score >= CAPTURE_THRESHOLD) all.push({ file, nodeId: w.node.id, line: w.node.sourceRef.line, score })
    }
  }
  all.sort((a, b) => b.score - a.score)
  const candidates = all.slice(0, 5)
  const [first, second] = candidates
  const best = first && (!second || first.score - second.score >= CAPTURE_MARGIN) ? first : null
  return { best, candidates }
}
