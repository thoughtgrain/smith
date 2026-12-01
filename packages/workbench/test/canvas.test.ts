import { describe, expect, test } from 'bun:test'
import { parseJsx } from '../src/adapters/react-jsx/parse'
import {
  CANVAS_PROTOCOL, MAX_NODES, buildSrcdoc, createNonce, hostMessage, parseFrameMessage, runtimeSource,
} from '../src/canvas'
import { hitTest, toCanvas, toScreen, zoomAt } from '../src/canvas/geometry'
import { ancestors, describeLayer, flattenLayers, siblingOf, visibleLayers } from '../src/canvas/tree'
import { fixture } from './helpers'

const NONCE = 'a'.repeat(32)
const layout = (nodes: unknown, extra: Record<string, unknown> = {}) =>
  ({ protocol: CANVAS_PROTOCOL, nonce: NONCE, type: 'layout', nodes, width: 800, height: 600, ...extra })

describe('canvas protocol', () => {
  test('accepts a well-formed layout', () => {
    const msg = parseFrameMessage(layout([{ id: 'r0', x: 0, y: 0, w: 100, h: 50 }, { id: 'r0.1', x: 8, y: 8, w: 20, h: 10 }]), NONCE)
    expect(msg).toEqual({ type: 'layout', nodes: [{ id: 'r0', x: 0, y: 0, w: 100, h: 50 }, { id: 'r0.1', x: 8, y: 8, w: 20, h: 10 }], width: 800, height: 600 })
  })

  test('drops extra fields from boxes', () => {
    const msg = parseFrameMessage(layout([{ id: 'r0', x: 0, y: 0, w: 1, h: 1, evil: '<script>' }]), NONCE)
    expect(msg?.type === 'layout' && Object.keys(msg.nodes[0]!)).toEqual(['id', 'x', 'y', 'w', 'h'])
  })

  test('refuses the wrong nonce, protocol, or an empty nonce', () => {
    expect(parseFrameMessage(layout([]), 'b'.repeat(32))).toBeNull()
    expect(parseFrameMessage({ ...layout([]), protocol: 'craft-pages/v1' }, NONCE)).toBeNull()
    expect(parseFrameMessage({ ...layout([]), nonce: '' }, '')).toBeNull()
  })

  test('refuses bad ids, non-finite numbers, negative sizes and floods', () => {
    expect(parseFrameMessage(layout([{ id: 'x"><img', x: 0, y: 0, w: 1, h: 1 }]), NONCE)).toBeNull()
    expect(parseFrameMessage(layout([{ id: 'r0', x: NaN, y: 0, w: 1, h: 1 }]), NONCE)).toBeNull()
    expect(parseFrameMessage(layout([{ id: 'r0', x: 0, y: 0, w: -1, h: 1 }]), NONCE)).toBeNull()
    expect(parseFrameMessage(layout([{ id: 'r0', x: 1e9, y: 0, w: 1, h: 1 }]), NONCE)).toBeNull()
    const flood = Array.from({ length: MAX_NODES + 1 }, (_, i) => ({ id: `r${i % 9000}`, x: 0, y: 0, w: 1, h: 1 }))
    expect(parseFrameMessage(layout(flood), NONCE)).toBeNull()
    expect(parseFrameMessage({ protocol: CANVAS_PROTOCOL, nonce: NONCE, type: 'navigate', url: 'https://x' }, NONCE)).toBeNull()
  })

  test('host messages are checked before they leave', () => {
    expect(hostMessage({ type: 'preview', id: 'r0.1', classes: ['p-4', 'md:gap-2'] }, NONCE)).toMatchObject({ protocol: CANVAS_PROTOCOL, nonce: NONCE })
    expect(() => hostMessage({ type: 'preview', id: 'r0', classes: ['a b'] }, NONCE)).toThrow()
    expect(() => hostMessage({ type: 'preview', id: 'r0', classes: ['x"onload="1'] }, NONCE)).toThrow()
    expect(() => hostMessage({ type: 'text', id: '../x', text: 'hi' }, NONCE)).toThrow()
  })

  test('nonces are 128-bit hex', () => {
    expect(createNonce()).toMatch(/^[0-9a-f]{32}$/)
    expect(createNonce()).not.toBe(createNonce())
  })
})

describe('srcdoc', () => {
  test('blocks the network and only runs the nonce script', () => {
    const doc = buildSrcdoc({ body: '<div data-wb-id="r0">Hi</div>', css: '.a{color:red}' }, NONCE)
    expect(doc).toContain(`script-src 'nonce-${NONCE}'`)
    expect(doc).toContain("default-src 'none'")
    expect(doc).toContain(`<script nonce="${NONCE}">`)
  })

  test('CSS can\'t close its style element', () => {
    const doc = buildSrcdoc({ body: '', css: 'a{}</style><script>alert(1)</script>' }, NONCE)
    expect(doc).not.toContain('</style><script>alert')
  })

  test('the runtime refuses a non-hex nonce and parses as JavaScript', () => {
    expect(() => runtimeSource('nope"; alert(1); "')).toThrow()
    expect(() => new Function(runtimeSource(NONCE))).not.toThrow()
  })
})

describe('geometry', () => {
  const boxes = [
    { id: 'r0', x: 0, y: 0, w: 400, h: 300 },
    { id: 'r0.1', x: 20, y: 20, w: 200, h: 100 },
    { id: 'r0.1.0', x: 30, y: 30, w: 50, h: 20 },
    { id: 'r0.2', x: 0, y: 0, w: 0, h: 0 },
  ]
  test('the deepest box under a point wins', () => {
    expect(hitTest(boxes, { x: 35, y: 35 })?.id).toBe('r0.1.0')
    expect(hitTest(boxes, { x: 150, y: 90 })?.id).toBe('r0.1')
    expect(hitTest(boxes, { x: 390, y: 290 })?.id).toBe('r0')
    expect(hitTest(boxes, { x: 500, y: 10 })).toBeNull()
  })
  test('zooming keeps the point under the pointer still', () => {
    const v = { zoom: 1, panX: 100, panY: 50 }
    const screen = { x: 300, y: 200 }
    const before = toCanvas(screen, v)
    const after = zoomAt(v, screen, 2)
    expect(toScreen(before, after)).toEqual(screen)
    expect(zoomAt(v, screen, 100).zoom).toBe(8)
  })
})

describe('layer tree', () => {
  const { roots } = parseJsx(fixture('Card.tsx'), 'Card.tsx')
  const layers = flattenLayers(roots)

  test('lists elements and components, not text', () => {
    expect([...layers.keys()]).toEqual(['r0', 'r0.0', 'r0.1', 'r0.1.0', 'r0.1.1', 'r0.1.1.0', 'r0.1.1.2'])
  })

  test('walks siblings and ancestors', () => {
    expect(siblingOf(layers, 'r0.0', 1)).toBe('r0.1')
    expect(siblingOf(layers, 'r0.1', 1)).toBeNull()
    expect(ancestors(layers, 'r0.1.1.0')).toEqual(['r0.1.1', 'r0.1', 'r0'])
  })

  test('shows children only when expanded', () => {
    expect(visibleLayers(layers, new Set()).map(l => l.id)).toEqual(['r0'])
    expect(visibleLayers(layers, new Set(['r0'])).map(l => l.id)).toEqual(['r0', 'r0.0', 'r0.1'])
  })

  test('says where a layer is, in words', () => {
    expect(describeLayer(layers, 'r0.1')).toBe('div, 2 of 2, in article, 2 children')
    expect(describeLayer(layers, 'r0.1.1.0')).toBe('span, 1 of 2, in div')
  })
})
