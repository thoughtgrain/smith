/**
 * workbench-canvas/v1: the postMessage contract between a canvas frame and the Workbench view.
 *
 * Each frame is an opaque sandboxed iframe (`sandbox="allow-scripts"`, never `allow-same-origin`,
 * rendered from `srcdoc`), the same trust model as Pages (apps/electron/src/shared/page-bridge.ts).
 * Its HTML is project code that a model may have written, so nothing it says is trusted by shape
 * alone. The host checks, for every incoming message:
 *   1. `event.source` is exactly that frame's contentWindow (the host's job),
 *   2. `event.origin === 'null'` (the host's job),
 *   3. the message parses against this module's strict schema with bounded sizes (this module),
 *   4. it echoes the nonce the host put in that frame's srcdoc (this module, given the nonce).
 *
 * The frame never receives pointer events in design mode: the overlay hit-tests against the
 * geometry the frame reports, so hover and drag never wait on a frame.
 *
 *   host → frame
 *     measure   {}                          report layout now
 *     preview   { id, classes }             replace one node's classes until reset (Tailwind's instant preview)
 *     style     { id, property, value }     set one inline declaration until reset (plain CSS's; '' removes it)
 *     text      { id, text }                replace one text node's text until reset
 *     reset     {}                          drop every preview
 *
 *   frame → host
 *     layout    { nodes, width, height }    every [data-wb-id] box, in document coordinates
 *     error     { message }                 the runtime hit something it couldn't handle
 *
 * Pure (no DOM, no Node) so it's unit-testable and both sides can import it.
 */

export const CANVAS_PROTOCOL = 'workbench-canvas/v1'

/** Bounds: a frame can't flood the host */
export const MAX_NODES = 5000
export const MAX_ID_LENGTH = 64
export const MAX_CLASSES = 200
export const MAX_CLASS_LENGTH = 200
export const MAX_TEXT_LENGTH = 10_000
export const MAX_COORD = 1_000_000
export const MAX_STYLE_VALUE = 500

/** A CSS property name, custom properties included */
const STYLE_PROPERTY = /^(--[\w-]{1,62}|-?[a-z][a-z-]{0,62})$/
/** One value: no statement or block breaks, no markup */
const STYLE_VALUE = /^[^;{}<>]*$/

/** IR path ids: `r0`, `r0.1.2` */
const NODE_ID = /^r\d{1,4}(\.\d{1,4}){0,48}$/
/** One Tailwind class token: no whitespace, no quotes or angle brackets */
const CLASS_TOKEN = /^[^\s"'<>`]{1,200}$/

export interface NodeBox {
  id: string
  x: number
  y: number
  w: number
  h: number
}

export type HostToFrame =
  | { type: 'measure' }
  | { type: 'preview'; id: string; classes: string[] }
  | { type: 'style'; id: string; property: string; value: string }
  | { type: 'text'; id: string; text: string }
  | { type: 'reset' }

export type FrameToHost =
  | { type: 'layout'; nodes: NodeBox[]; width: number; height: number }
  | { type: 'error'; message: string }

export type Envelope<T> = T & { protocol: typeof CANVAS_PROTOCOL; nonce: string }

export function isNodeId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_ID_LENGTH && NODE_ID.test(value)
}

export function isStyleProperty(value: unknown): value is string {
  return typeof value === 'string' && STYLE_PROPERTY.test(value)
}

export function isStyleValue(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_STYLE_VALUE && STYLE_VALUE.test(value)
}

export function isClassToken(value: unknown): value is string {
  return typeof value === 'string' && CLASS_TOKEN.test(value)
}

function isCoord(value: unknown, min = -MAX_COORD): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= MAX_COORD
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Parses a message a frame sent. Returns null for anything malformed, from another protocol, or
 * with the wrong nonce, so a hostile frame can't make the host act on a half-valid message.
 */
export function parseFrameMessage(data: unknown, nonce: string): FrameToHost | null {
  if (!isRecord(data) || data.protocol !== CANVAS_PROTOCOL || data.nonce !== nonce || !nonce) return null
  if (data.type === 'layout') {
    const { nodes, width, height } = data
    if (!Array.isArray(nodes) || nodes.length > MAX_NODES) return null
    if (!isCoord(width, 0) || !isCoord(height, 0)) return null
    const out: NodeBox[] = []
    for (const n of nodes) {
      if (!isRecord(n) || !isNodeId(n.id)) return null
      if (!isCoord(n.x) || !isCoord(n.y) || !isCoord(n.w, 0) || !isCoord(n.h, 0)) return null
      out.push({ id: n.id, x: n.x, y: n.y, w: n.w, h: n.h })
    }
    return { type: 'layout', nodes: out, width, height }
  }
  if (data.type === 'error') {
    if (typeof data.message !== 'string') return null
    return { type: 'error', message: data.message.slice(0, 500) }
  }
  return null
}

/** Builds a host message, checked the same way the frame's runtime checks it */
export function hostMessage(message: HostToFrame, nonce: string): Envelope<HostToFrame> {
  if (message.type === 'preview') {
    if (!isNodeId(message.id)) throw new Error(`Not a node id: ${message.id}`)
    if (message.classes.length > MAX_CLASSES || !message.classes.every(isClassToken)) {
      throw new Error('Preview classes must be single class tokens')
    }
  }
  if (message.type === 'style') {
    if (!isNodeId(message.id)) throw new Error(`Not a node id: ${message.id}`)
    if (!isStyleProperty(message.property) || !isStyleValue(message.value)) throw new Error('A style preview is one property and one value')
  }
  if (message.type === 'text') {
    if (!isNodeId(message.id)) throw new Error(`Not a node id: ${message.id}`)
    if (message.text.length > MAX_TEXT_LENGTH) throw new Error('Preview text is too long')
  }
  return { ...message, protocol: CANVAS_PROTOCOL, nonce }
}

/** A fresh nonce for one frame load: 128 bits, hex */
export function createNonce(random: (bytes: Uint8Array) => Uint8Array = b => crypto.getRandomValues(b)): string {
  return Array.from(random(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
}
