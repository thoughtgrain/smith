/**
 * Draw's canvas: the page's layers as SVG under a screen-space overlay (selection, handles, guides,
 * the marquee, the pen's next segment), and every pointer and keyboard gesture.
 *
 * Gestures work from the drawing as it was when they began and commit with a merge key, so a drag
 * redraws live and undoes in one step (packages/draw history.ts).
 *
 * Accessibility: the canvas is one focus stop (a group with its own role description and help);
 * its drawn content is hidden from assistive tech because the Layers tree describes the same
 * layers in words. Every gesture here has a keyboard path, and what changes is announced.
 * Tab always leaves (2.1.2); single-key shortcuts only work while the canvas has focus (2.1.4).
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import {
  applyOps, apply as applyMatrix, frameAt, getNode, getPage, invert, isContainer, make, marqueeSelect, moveBy, normalizePath, reparent,
  resizeSelection, rotateBy, snapBox, snapPoint, snapTargets, topmostOf, unionBounds, worldCorners, worldMatrix,
  boxUnder, duplicate, hexToRgb, luminance, flowIndexAt, inFlow, representativeColor,
  type Drawing, type Guide, type Handle, type Op, type PathNode, type SubPath, type TextNode, type Vec,
} from '@craft-agent/draw'
import { PageContent, type RenderContext } from './NodeView'
import { HANDLE_DRAWN, HANDLE_REACH, ROTATE_REACH, deeperPick, hitAt, pickFromHit, toPage, toScreen } from './gestures'
import { cssFont } from './text-layout'
import type { DrawingEditor, Tool } from './useDrawingEditor'
import { describeLayer } from './describe'

const SNAP_PX = 6
const DRAG_START_PX = 3

type Gesture =
  | { kind: 'pan'; start: Vec; origin: { x: number; y: number } }
  | { kind: 'marquee'; start: Vec; current: Vec; scope: string; base: string[]; additive: boolean }
  | { kind: 'move'; start: Vec; startScreen: Vec; doc: Drawing; ids: string[]; key: string; started: boolean; altCopy: boolean }
  | { kind: 'resize'; handle: Handle; doc: Drawing; ids: string[]; key: string }
  | { kind: 'rotate'; doc: Drawing; ids: string[]; key: string; center: Vec; startAngle: number }
  | { kind: 'create'; tool: Exclude<Tool, 'select' | 'hand' | 'pen'>; start: Vec; current: Vec; startScreen: Vec }
  | { kind: 'pen-handle'; id: string; sub: number; index: number; key: string }
  | { kind: 'point'; id: string; sub: number; index: number; part: 'anchor' | 'in' | 'out'; doc: Drawing; start: Vec; key: string }
  | { kind: 'paint'; id: string; index: number; handle: PaintHandle['handle']; key: string }

/** A draggable handle of the fill being edited on the canvas, in screen space */
interface PaintHandle {
  handle: 'from' | 'to' | 'center' | 'rx' | 'ry' | number
  at: Vec
  color: string
}

export interface PointSelection {
  id: string
  sub: number
  index: number
}

interface Props {
  editor: DrawingEditor
  /** Called with a new layer's id after a shape tool makes it */
  onCreated: (id: string) => void
  pointEdit: string | null
  setPointEdit: (id: string | null) => void
  /** The toolbar's handle on the canvas's zoom */
  zoomRef: React.Ref<CanvasZoom>
}

let gestureSerial = 0
const gestureKey = (kind: string) => `${kind}:${++gestureSerial}`

/** True when the layer is placed by its parent's auto layout */
function isInFlow(doc: Drawing, id: string): boolean {
  const node = getNode(doc, id)
  return !!node && inFlow(getNode(doc, node.parent), node)
}

/** The angle of a layer on the page, in degrees */
function worldRotation(doc: Drawing, id: string): number {
  const m = worldMatrix(doc, id)
  return (Math.atan2(m[1], m[0]) * 180) / Math.PI
}

export function DrawCanvas({ editor, onCreated, pointEdit, setPointEdit, zoomRef }: Props) {
  const { t } = useTranslation()
  const { doc, pageId, selection, select, tool, setTool, viewport, setViewport, commit, endGesture, announce } = editor
  const page = getPage(doc, pageId)!
  const root = React.useRef<HTMLDivElement>(null)
  const [size, setSize] = React.useState({ width: 800, height: 600 })
  const gesture = React.useRef<Gesture | null>(null)
  const [, force] = React.useReducer((n: number) => n + 1, 0)
  const [guides, setGuides] = React.useState<Guide[]>([])
  const [hover, setHover] = React.useState<string | null>(null)
  const [pointer, setPointer] = React.useState<Vec | null>(null)
  const [spaceHeld, setSpaceHeld] = React.useState(false)
  const [editing, setEditing] = React.useState<{ id: string; isNew: boolean } | null>(null)
  const [pen, setPen] = React.useState<{ id: string; key: string } | null>(null)
  const [pointSel, setPointSel] = React.useState<PointSelection | null>(null)
  const docRef = React.useRef(doc)
  docRef.current = doc

  // Track the canvas's size, for fit and centring
  React.useEffect(() => {
    const el = root.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }))
    ro.observe(el)
    setSize({ width: el.clientWidth, height: el.clientHeight })
    return () => ro.disconnect()
  }, [])

  // Leaving the pen tool finishes the path in progress
  React.useEffect(() => {
    if (tool !== 'pen' && pen) finishPen()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool])

  React.useEffect(() => {
    if (pointEdit && !getNode(doc, pointEdit)) setPointEdit(null)
  }, [doc, pointEdit, setPointEdit])

  const ctx: RenderContext = React.useMemo(() => ({ doc, assets: editor.assets, editingText: editing?.id ?? null }), [doc, editor.assets, editing])

  function local(e: { clientX: number; clientY: number }): Vec {
    const r = root.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  // ---- Selection geometry (screen space) ----
  const selBox = React.useMemo(() => {
    const ids = topmostOf(doc, selection).filter(id => getNode(doc, id))
    if (ids.length === 0) return null
    if (ids.length === 1) {
      const corners = worldCorners(doc, ids[0]!).map(p => toScreen(viewport, p))
      return { ids, corners, single: true }
    }
    const b = unionBounds(doc, ids)!
    const corners = [
      { x: b.x, y: b.y }, { x: b.x + b.width, y: b.y }, { x: b.x + b.width, y: b.y + b.height }, { x: b.x, y: b.y + b.height },
    ].map(p => toScreen(viewport, p))
    return { ids, corners, single: false }
  }, [doc, selection, viewport])

  /** The handles of the fill being edited on the canvas, and the lines between them */
  const paintHandles = React.useMemo((): { handles: PaintHandle[]; lines: [Vec, Vec][]; ellipse?: { c: Vec; a: Vec; b: Vec } } | null => {
    const pe = editor.paintEdit
    const node = pe ? getNode(doc, pe.id) : undefined
    const f = node && pe ? node.fills[pe.index] : undefined
    if (!node || !f || f.type === 'solid') return null
    const m = worldMatrix(doc, node.id)
    const at = (fx: number, fy: number) => toScreen(viewport, applyMatrix(m, { x: fx * node.width, y: fy * node.height }))
    if (f.type === 'linear') {
      const a = at(f.from.x, f.from.y)
      const b = at(f.to.x, f.to.y)
      const st = [...f.stops].sort((x, y) => x.offset - y.offset)
      return { handles: [{ handle: 'from', at: a, color: st[0]!.color }, { handle: 'to', at: b, color: st[st.length - 1]!.color }], lines: [[a, b]] }
    }
    if (f.type === 'radial') {
      const c = at(f.center.x, f.center.y)
      const rx = at(f.center.x + f.radius.x, f.center.y)
      const ry = at(f.center.x, f.center.y + f.radius.y)
      return { handles: [{ handle: 'center', at: c, color: f.stops[0]!.color }, { handle: 'rx', at: rx, color: f.stops[f.stops.length - 1]!.color }, { handle: 'ry', at: ry, color: f.stops[f.stops.length - 1]!.color }], lines: [[c, rx], [c, ry]], ellipse: { c, a: rx, b: ry } }
    }
    const pts = f.points.map(pt => at(pt.x, pt.y))
    const lines: [Vec, Vec][] = []
    for (let r = 0; r < f.rows; r++) {
      for (let c = 0; c < f.cols; c++) {
        if (c < f.cols - 1) lines.push([pts[r * f.cols + c]!, pts[r * f.cols + c + 1]!])
        if (r < f.rows - 1) lines.push([pts[r * f.cols + c]!, pts[(r + 1) * f.cols + c]!])
      }
    }
    return { handles: pts.map((p, i) => ({ handle: i, at: p, color: f.points[i]!.color })), lines }
  }, [doc, editor.paintEdit, viewport])

  /** Drags a fill's handle: the pointer, in the layer's own box as fractions */
  function paintDrag(g: Extract<Gesture, { kind: 'paint' }>, p: Vec) {
    const node = getNode(docRef.current, g.id)
    const f = node?.fills[g.index]
    if (!node || !f || f.type === 'solid') return
    const l = applyMatrix(invert(worldMatrix(docRef.current, node.id)), p)
    const q = (n: number) => Math.round(n * 10000) / 10000
    const fx = q(l.x / Math.max(node.width, 1e-6))
    const fy = q(l.y / Math.max(node.height, 1e-6))
    let next = f
    if (f.type === 'linear' && (g.handle === 'from' || g.handle === 'to')) next = { ...f, [g.handle]: { x: fx, y: fy } }
    else if (f.type === 'radial') {
      if (g.handle === 'center') next = { ...f, center: { x: fx, y: fy } }
      if (g.handle === 'rx') next = { ...f, radius: { ...f.radius, x: Math.max(0.01, Math.abs(fx - f.center.x)) } }
      if (g.handle === 'ry') next = { ...f, radius: { ...f.radius, y: Math.max(0.01, Math.abs(fy - f.center.y)) } }
    } else if (f.type === 'mesh' && typeof g.handle === 'number') {
      next = { ...f, points: f.points.map((pt, i) => (i === g.handle ? { ...pt, x: fx, y: fy } : pt)) }
    }
    commit([{ type: 'set', id: node.id, props: { fills: node.fills.map((x, i) => (i === g.index ? next : x)) } }], t('draw.action.fill'), g.key)
  }

  function handleAt(p: Vec): { kind: 'resize'; handle: Handle } | { kind: 'rotate' } | null {
    if (!selBox || tool !== 'select' || pointEdit) return null
    if (selBox.ids.some(id => getNode(doc, id)?.locked)) return null
    const [nw, ne, se, sw] = selBox.corners as [Vec, Vec, Vec, Vec]
    const mid = (a: Vec, b: Vec) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
    const handles: [Handle, Vec][] = [['nw', nw], ['ne', ne], ['se', se], ['sw', sw], ['n', mid(nw, ne)], ['e', mid(ne, se)], ['s', mid(se, sw)], ['w', mid(sw, nw)]]
    const small = Math.hypot(ne.x - nw.x, ne.y - nw.y) < 24 || Math.hypot(sw.x - nw.x, sw.y - nw.y) < 24
    for (const [h, at] of handles) {
      if (small && h.length === 1) continue
      if (Math.abs(p.x - at.x) <= HANDLE_REACH && Math.abs(p.y - at.y) <= HANDLE_REACH) return { kind: 'resize', handle: h }
    }
    for (const at of [nw, ne, se, sw]) {
      const d = Math.hypot(p.x - at.x, p.y - at.y)
      if (d > HANDLE_REACH && d <= ROTATE_REACH && !insidePolygon(p, selBox.corners)) return { kind: 'rotate' }
    }
    return null
  }

  /** Top-level frames' name labels, which pick the frame itself */
  const frameLabels = React.useMemo(() => page.children.flatMap(id => {
    const node = getNode(doc, id)
    if (node?.type !== 'frame' || !node.visible) return []
    const tl = toScreen(viewport, worldCorners(doc, id)[0])
    return [{ id, name: node.name, x: tl.x, y: tl.y - 6 }]
  }), [doc, page.children, viewport])

  function labelAt(p: Vec): string | null {
    for (const l of frameLabels) {
      if (p.x >= l.x && p.x <= l.x + Math.max(40, l.name.length * 7) && p.y >= l.y - 14 && p.y <= l.y + 2) return l.id
    }
    return null
  }

  // ---- Pointer ----
  function onPointerDown(e: React.PointerEvent) {
    if (e.button !== 0 && e.button !== 1) return
    root.current!.focus({ preventScroll: true })
    const s = local(e)
    const p = toPage(viewport, s)
    root.current!.setPointerCapture(e.pointerId)

    if (e.button === 1 || tool === 'hand' || spaceHeld) {
      gesture.current = { kind: 'pan', start: s, origin: { x: viewport.x, y: viewport.y } }
      return
    }

    if (tool === 'pen') return penDown(p, e)
    if (pointEdit) {
      if (pointDown(p, e)) return
    }

    if (tool !== 'select') {
      gesture.current = { kind: 'create', tool, start: p, current: p, startScreen: s }
      force()
      return
    }

    if (paintHandles && editor.paintEdit) {
      const hit = paintHandles.handles.find(ph => Math.hypot(s.x - ph.at.x, s.y - ph.at.y) <= HANDLE_REACH)
      if (hit) {
        gesture.current = { kind: 'paint', id: editor.paintEdit.id, index: editor.paintEdit.index, handle: hit.handle, key: gestureKey('paint') }
        return
      }
    }

    const h = handleAt(s)
    if (h?.kind === 'resize') {
      gesture.current = { kind: 'resize', handle: h.handle, doc, ids: selBox!.ids, key: gestureKey('resize') }
      return
    }
    if (h?.kind === 'rotate') {
      const b = unionBounds(doc, selBox!.ids)!
      const center = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
      gesture.current = { kind: 'rotate', doc, ids: selBox!.ids, key: gestureKey('rotate'), center, startAngle: Math.atan2(p.y - center.y, p.x - center.x) }
      return
    }

    const label = labelAt(s)
    const path = label ? [label] : hitAt(doc, pageId, p, viewport.zoom)
    if (path) {
      const picked = pickFromHit(doc, path, selection, e.metaKey || e.ctrlKey)
      let ids = selection
      if (e.shiftKey) ids = selection.includes(picked) ? selection.filter(i => i !== picked) : [...selection, picked]
      else if (!selection.includes(picked)) ids = [picked]
      select(ids)
      if (!e.shiftKey && ids.length > 0) {
        gesture.current = { kind: 'move', start: p, startScreen: s, doc, ids, key: gestureKey('move'), started: false, altCopy: e.altKey }
      }
      return
    }

    // Empty canvas: a marquee, scoped to the frame it starts in
    if (pointEdit) setPointEdit(null)
    const scope = frameAt(doc, pageId, p)
    gesture.current = { kind: 'marquee', start: p, current: p, scope, base: e.shiftKey ? selection : [], additive: e.shiftKey }
    if (!e.shiftKey) select([])
    force()
  }

  /** Double-click: edit a text, edit a path's points, or go one level into a group or frame */
  function onDblClick(e: React.MouseEvent) {
    if (tool !== 'select' || editing) return
    const p = toPage(viewport, local(e))
    const path = hitAt(docRef.current, pageId, p, viewport.zoom)
    if (!path) return
    const current = selection.find(id => path.includes(id))
    onDoubleClick(path, current ?? pickFromHit(docRef.current, path, selection, e.metaKey || e.ctrlKey))
  }

  function onDoubleClick(path: string[], picked: string) {
    const node = getNode(doc, picked)
    if (node?.type === 'text' && !node.locked) return startEditing(picked, false)
    if (node?.type === 'path' && !node.locked) {
      setPointEdit(picked)
      setPointSel(null)
      announce(t('draw.canvas.pointEditOn'))
      return
    }
    const deeper = deeperPick(path, picked)
    if (deeper) {
      select([deeper])
      const node = getNode(docRef.current, deeper)
      if (node?.type === 'text' && !node.locked) startEditing(deeper, false)
    }
  }

  function onPointerMove(e: React.PointerEvent) {
    const s = local(e)
    const p = toPage(viewport, s)
    setPointer(p)
    const g = gesture.current
    if (!g) {
      if (tool === 'select' && !pointEdit) {
        const path = hitAt(doc, pageId, p, viewport.zoom)
        setHover(path ? pickFromHit(doc, path, selection, e.metaKey || e.ctrlKey) : null)
      }
      return
    }
    const threshold = SNAP_PX / viewport.zoom
    switch (g.kind) {
      case 'pan':
        setViewport(v => ({ ...v, x: g.origin.x + (s.x - g.start.x), y: g.origin.y + (s.y - g.start.y) }))
        return
      case 'marquee': {
        g.current = p
        const box = rectOf(g.start, p)
        const found = marqueeSelect(doc, g.scope, box)
        select(g.additive ? [...new Set([...g.base, ...found])] : found)
        force()
        return
      }
      case 'move': {
        if (!g.started) {
          if (Math.hypot(s.x - g.startScreen.x, s.y - g.startScreen.y) < DRAG_START_PX) return
          g.started = true
          if (g.altCopy) {
            // Option-drag moves copies; the originals stay.
            const copy = duplicate(g.doc, g.ids, 0)
            commit(copy.ops, t('draw.action.duplicate'), g.key)
            g.doc = applyOps(g.doc, copy.ops).doc
            g.ids = copy.ids
            select(copy.ids)
          }
        }
        let dx = p.x - g.start.x
        let dy = p.y - g.start.y
        if (e.shiftKey) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0
          else dx = 0
        }
        const box = unionBounds(g.doc, g.ids)!
        const snap = e.altKey && !g.altCopy ? { dx: 0, dy: 0, guides: [] } : snapBox({ ...box, x: box.x + dx, y: box.y + dy }, snapTargets(g.doc, g.ids), threshold)
        setGuides(snap.guides)
        // Inside an auto-layout frame the layer follows the pointer freely; the drop puts it in its place in the flow
        const flowing = g.ids.some(id => isInFlow(g.doc, id))
        commit(moveBy(g.doc, g.ids, dx + snap.dx, dy + snap.dy), t('draw.action.move'), g.key, { noReflow: flowing })
        return
      }
      case 'resize': {
        const snap = e.altKey ? { dx: 0, dy: 0, guides: [] } : snapPoint(p, snapTargets(g.doc, g.ids), threshold)
        setGuides(snap.guides)
        commit(resizeSelection(g.doc, g.ids, g.handle, { x: p.x + snap.dx, y: p.y + snap.dy }, { keepRatio: e.shiftKey, fromCenter: e.altKey }), t('draw.action.resize'), g.key)
        return
      }
      case 'rotate': {
        let deg = ((Math.atan2(p.y - g.center.y, p.x - g.center.x) - g.startAngle) * 180) / Math.PI
        if (e.shiftKey) deg = Math.round(deg / 15) * 15
        commit(rotateBy(g.doc, g.ids, deg, g.center), t('draw.action.rotate'), g.key)
        return
      }
      case 'create': {
        g.current = p
        force()
        return
      }
      case 'pen-handle':
        return penDrag(g, p, e.altKey)
      case 'point':
        return pointDrag(g, p, e.altKey)
      case 'paint':
        return paintDrag(g, p)
    }
  }

  function onPointerUp(e: React.PointerEvent) {
    const g = gesture.current
    gesture.current = null
    setGuides([])
    try { root.current?.releasePointerCapture(e.pointerId) } catch { /* already released */ }
    if (!g) return
    const s = local(e)
    const p = toPage(viewport, s)
    switch (g.kind) {
      case 'move': {
        if (!g.started) break
        // Dropped onto a frame (or off one): it moves in, keeping its place on the page
        const current = docRef.current
        const target = frameAt(current, pageId, p, new Set(g.ids))
        const targetNode = getNode(current, target)
        if (targetNode?.type === 'frame' && targetNode.layout) {
          // Into the flow, at the place the pointer is
          let index = flowIndexAt(current, target, p, new Set(g.ids))
          const ops: Op[] = []
          for (const id of g.ids) {
            const node = getNode(current, id)
            if (!node) continue
            if (node.parent === target) {
              const from = targetNode.children.indexOf(id)
              if (from >= 0 && from < index) index--
              ops.push({ type: 'move', id, parent: target, index: index++ })
            } else {
              ops.push(...reparent(current, [id], target, index++))
            }
          }
          commit(ops.length ? ops : [{ type: 'set', id: g.ids[0]!, props: {} }], t('draw.action.move'), g.key)
        } else {
          const leaving = g.ids.filter(id => getNode(current, id)?.parent !== target)
          if (leaving.length > 0) commit(reparent(current, leaving, target), t('draw.action.move'), g.key)
        }
        endGesture()
        announceSelection(g.ids, docRef.current)
        break
      }
      case 'resize':
      case 'rotate':
        endGesture()
        announceSelection(g.ids, docRef.current)
        break
      case 'marquee':
        force()
        if (selection.length) announce(t('draw.canvas.selectedCount', { count: selection.length }))
        break
      case 'create':
        finishCreate(g, s, e.shiftKey, e.altKey)
        break
      // A path in progress stays one undo step until it's finished (finishPen seals it)
      case 'pen-handle':
        break
      case 'point':
      case 'paint':
        endGesture()
        break
    }
  }

  function finishCreate(g: Extract<Gesture, { kind: 'create' }>, s: Vec, square: boolean, fromCenter: boolean) {
    const dragged = Math.hypot(s.x - g.startScreen.x, s.y - g.startScreen.y) >= DRAG_START_PX
    let box = rectOf(g.start, g.current)
    if (square) {
      const side = Math.max(box.width, box.height)
      box = { x: g.current.x < g.start.x ? g.start.x - side : g.start.x, y: g.current.y < g.start.y ? g.start.y - side : g.start.y, width: side, height: side }
    }
    if (fromCenter) box = { x: g.start.x - box.width, y: g.start.y - box.height, width: box.width * 2, height: box.height * 2 }
    createShape(g.tool, dragged ? box : null, g.start, g.current)
  }

  /** Makes a layer with a tool, in the frame under its first point. `box` null means a click: default size. */
  function createShape(kind: Exclude<Tool, 'select' | 'hand' | 'pen'>, box: { x: number; y: number; width: number; height: number } | null, from: Vec, to: Vec) {
    const current = docRef.current
    const parent = frameAt(current, pageId, from)
    const def = kind === 'frame' ? { width: 390, height: 844 } : kind === 'text' ? { width: 200, height: 24 } : { width: 100, height: 100 }
    const pageBox = box ?? { x: from.x, y: from.y, ...def }
    const inParent = boxUnder(current, parent, { ...pageBox, x: Math.round(pageBox.x), y: Math.round(pageBox.y), width: Math.max(1, Math.round(pageBox.width)), height: Math.max(1, Math.round(pageBox.height)) })
    const count = Object.values(current.nodes).filter(n => n.type === (kind === 'line' ? 'path' : kind)).length + 1
    let node
    switch (kind) {
      case 'frame': node = make.frame(parent, { ...inParent, name: t('draw.layer.frameN', { n: count }) }); break
      case 'rect': node = make.rect(parent, { ...inParent, name: t('draw.layer.rectN', { n: count }) }); break
      case 'ellipse': node = make.ellipse(parent, { ...inParent, name: t('draw.layer.ellipseN', { n: count }) }); break
      case 'text': {
        node = make.text(parent, { ...inParent, name: t('draw.layer.text'), text: '' })
        if (box) node.sizing = 'auto-height'
        break
      }
      case 'line': {
        const a = box ? from : { x: from.x, y: from.y }
        const b = box ? to : { x: from.x + 100, y: from.y }
        node = make.path(parent, { x: 0, y: 0, width: 0, height: 0, name: t('draw.layer.lineN', { n: count }) })
        const startLocal = boxUnder(current, parent, { x: a.x, y: a.y, width: 0, height: 0 })
        const endLocal = boxUnder(current, parent, { x: b.x, y: b.y, width: 0, height: 0 })
        const n = normalizePath(0, 0, [{ closed: false, points: [{ x: startLocal.x, y: startLocal.y }, { x: endLocal.x, y: endLocal.y }] }])
        Object.assign(node, n)
        break
      }
    }
    // A new layer goes on top of its frame, or of the page.
    const list = parent === pageId ? page.children : (getNode(current, parent) as { children: string[] }).children
    if (!commit([{ type: 'create', nodes: [node], parent, index: list.length }], t('draw.action.add'))) return
    select([node.id])
    setTool('select')
    onCreated(node.id)
    if (kind === 'text') startEditing(node.id, true)
    else requestAnimationFrame(() => announceSelection([node.id]))
  }

  // ---- Pen ----
  function penDown(p: Vec, e: React.PointerEvent) {
    const current = docRef.current
    const existing = pen && getNode(current, pen.id) as PathNode | undefined
    if (!existing) {
      const parent = frameAt(current, pageId, p)
      const at = boxUnder(current, parent, { x: p.x, y: p.y, width: 0, height: 0 })
      const count = Object.values(current.nodes).filter(n => n.type === 'path').length + 1
      const node = make.path(parent, { x: at.x, y: at.y, width: 0, height: 0, name: t('draw.layer.pathN', { n: count }) })
      node.subpaths = [{ closed: false, points: [{ x: 0, y: 0 }] }]
      const list = parent === pageId ? page.children : (getNode(current, parent) as { children: string[] }).children
      const key = gestureKey('pen')
      if (!commit([{ type: 'create', nodes: [node], parent, index: list.length }], t('draw.action.drawPath'), key, { sticky: true })) return
      setPen({ id: node.id, key })
      select([node.id])
      gesture.current = { kind: 'pen-handle', id: node.id, sub: 0, index: 0, key }
      announce(t('draw.canvas.penStarted'))
      return
    }
    const sp = existing.subpaths[existing.subpaths.length - 1]!
    const first = sp.points[0]!
    const firstOnPage = applyMatrix(worldMatrix(current, existing.id), first)
    const firstScreen = toScreen(viewport, firstOnPage)
    const s = toScreen(viewport, p)
    if (sp.points.length >= 2 && Math.hypot(s.x - firstScreen.x, s.y - firstScreen.y) <= 8) {
      updatePath(existing, existing.subpaths.map((x, i) => (i === existing.subpaths.length - 1 ? { ...x, closed: true } : x)), pen!.key)
      finishPen(true)
      return
    }
    const l = applyMatrix(invert(worldMatrix(current, existing.id)), p)
    const snapped = e.shiftKey ? snapAngle(sp.points[sp.points.length - 1]!, l) : l
    const key = pen!.key
    const next = { ...sp, points: [...sp.points, { x: snapped.x, y: snapped.y }] }
    updatePath(existing, existing.subpaths.map((x, i) => (i === existing.subpaths.length - 1 ? next : x)), key)
    gesture.current = { kind: 'pen-handle', id: existing.id, sub: existing.subpaths.length - 1, index: next.points.length - 1, key }
  }

  /** Dragging after placing a point pulls out its handles: smooth, or a corner with Option */
  function penDrag(g: Extract<Gesture, { kind: 'pen-handle' }>, p: Vec, corner: boolean) {
    const current = docRef.current
    const node = getNode(current, g.id) as PathNode | undefined
    if (!node) return
    const l = applyMatrix(invert(worldMatrix(current, node.id)), p)
    const sp = node.subpaths[g.sub]!
    const pt = sp.points[g.index]!
    const out = { x: l.x - pt.x, y: l.y - pt.y }
    if (Math.hypot(out.x, out.y) * viewport.zoom < DRAG_START_PX) return
    const updated = { ...pt, out, ...(corner ? {} : { in: { x: -out.x, y: -out.y } }) }
    const points = sp.points.map((x, i) => (i === g.index ? updated : x))
    updatePath(node, node.subpaths.map((x, i) => (i === g.sub ? { ...x, points } : x)), g.key)
  }

  function updatePath(node: PathNode, subpaths: SubPath[], key: string) {
    const n = normalizePath(node.x, node.y, subpaths)
    commit([{ type: 'set', id: node.id, props: n }], t('draw.action.drawPath'), key, { sticky: true })
  }

  function finishPen(closed = false) {
    const id = pen?.id
    setPen(null)
    if (!id) return
    const node = getNode(docRef.current, id) as PathNode | undefined
    if (!node) return
    const points = node.subpaths.reduce((n, sp) => n + sp.points.length, 0)
    if (points < 2) {
      commit([{ type: 'delete', id }], t('draw.action.drawPath'), pen?.key, { sticky: true })
      announce(t('draw.canvas.penCancelled'))
    } else {
      select([id])
      announce(closed ? t('draw.canvas.penClosed', { count: points }) : t('draw.canvas.penFinished', { count: points }))
    }
    endGesture()
    setTool('select')
  }

  // ---- Point editing ----
  function pointsOf(node: PathNode) {
    const m = worldMatrix(docRef.current, node.id)
    return node.subpaths.flatMap((sp, sub) => sp.points.map((pt, index) => ({
      sub, index, pt,
      anchor: toScreen(viewport, applyMatrix(m, pt)),
      in: pt.in ? toScreen(viewport, applyMatrix(m, { x: pt.x + pt.in.x, y: pt.y + pt.in.y })) : null,
      out: pt.out ? toScreen(viewport, applyMatrix(m, { x: pt.x + pt.out.x, y: pt.y + pt.out.y })) : null,
    })))
  }

  function pointDown(p: Vec, _e: React.PointerEvent): boolean {
    const node = pointEdit ? getNode(docRef.current, pointEdit) as PathNode | undefined : undefined
    if (!node) return false
    const s = toScreen(viewport, p)
    for (const entry of pointsOf(node)) {
      for (const part of ['in', 'out', 'anchor'] as const) {
        const at = entry[part]
        if (at && Math.hypot(s.x - at.x, s.y - at.y) <= HANDLE_REACH) {
          setPointSel({ id: node.id, sub: entry.sub, index: entry.index })
          gesture.current = { kind: 'point', id: node.id, sub: entry.sub, index: entry.index, part, doc: docRef.current, start: p, key: gestureKey('point') }
          return true
        }
      }
    }
    return false
  }

  function pointDrag(g: Extract<Gesture, { kind: 'point' }>, p: Vec, breakHandles: boolean) {
    const node = getNode(g.doc, g.id) as PathNode | undefined
    if (!node) return
    const inv = invert(worldMatrix(g.doc, g.id))
    const a = applyMatrix(inv, g.start)
    const b = applyMatrix(inv, p)
    const d = { x: b.x - a.x, y: b.y - a.y }
    const pt = node.subpaths[g.sub]!.points[g.index]!
    let updated = pt
    if (g.part === 'anchor') updated = { ...pt, x: pt.x + d.x, y: pt.y + d.y }
    else {
      const h = pt[g.part]!
      const moved = { x: h.x + d.x, y: h.y + d.y }
      const other = g.part === 'in' ? 'out' : 'in'
      const mirrored = !breakHandles && pt[other] && isSmooth(pt)
      updated = { ...pt, [g.part]: moved, ...(mirrored ? { [other]: mirror(moved, pt[other]!) } : {}) }
    }
    const subpaths = node.subpaths.map((sp, i) => (i === g.sub ? { ...sp, points: sp.points.map((x, j) => (j === g.index ? updated : x)) } : sp))
    const n = normalizePath(node.x, node.y, subpaths)
    commit([{ type: 'set', id: node.id, props: n }], t('draw.action.editPoints'), g.key)
  }

  // ---- Text editing in place ----
  function startEditing(id: string, isNew: boolean) {
    setEditing({ id, isNew })
    announce(t('draw.canvas.editingText'))
  }

  function stopEditing() {
    if (!editing) return
    const node = getNode(docRef.current, editing.id) as TextNode | undefined
    if (node && !node.text.trim()) commit([{ type: 'delete', id: node.id }], t('draw.action.delete'))
    else if (node) {
      const name = editing.isNew || node.name === t('draw.layer.text') ? node.text.split('\n')[0]!.slice(0, 40) : undefined
      if (name) commit([{ type: 'set', id: node.id, props: { name } }], t('draw.action.editText'), `text:${node.id}`)
    }
    endGesture()
    setEditing(null)
    root.current?.focus({ preventScroll: true })
  }

  // ---- Wheel: scroll pans, pinch or Cmd-scroll zooms about the pointer ----
  React.useEffect(() => {
    const el = root.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const s = { x: e.clientX - r.left, y: e.clientY - r.top }
      if (e.ctrlKey || e.metaKey) {
        setViewport(v => zoomAbout(v, s, Math.exp(-e.deltaY * 0.01)))
      } else {
        setViewport(v => ({ ...v, x: v.x - (e.shiftKey ? e.deltaY : e.deltaX), y: v.y - (e.shiftKey ? 0 : e.deltaY) }))
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [setViewport])

  // ---- Keyboard ----
  function onKeyDown(e: React.KeyboardEvent) {
    if (editing) return
    const mod = e.metaKey || e.ctrlKey
    if (e.key === ' ' && !mod) {
      setSpaceHeld(true)
      e.preventDefault()
      return
    }
    if (tool === 'pen' && pen) {
      if (e.key === 'Enter' || e.key === 'Escape') { finishPen(); e.preventDefault(); return }
    }
    if (pointEdit && pointKey(e)) { e.preventDefault(); return }
    const handled = canvasKey(e)
    if (handled) e.preventDefault()
  }

  function onKeyUp(e: React.KeyboardEvent) {
    if (e.key === ' ') setSpaceHeld(false)
  }

  /** Point editing keys: [ and ] pick a point, arrows move it, Delete removes it, Escape leaves */
  function pointKey(e: React.KeyboardEvent): boolean {
    const node = getNode(docRef.current, pointEdit!) as PathNode | undefined
    if (!node) return false
    const all = node.subpaths.flatMap((sp, sub) => sp.points.map((_, index) => ({ sub, index })))
    const at = pointSel ? all.findIndex(x => x.sub === pointSel.sub && x.index === pointSel.index) : -1
    if (e.key === 'Escape') {
      setPointEdit(null)
      setPointSel(null)
      announce(t('draw.canvas.pointEditOff'))
      return true
    }
    if (e.key === ']' || e.key === '[') {
      if (all.length === 0) return true
      const next = all[(at + (e.key === ']' ? 1 : all.length - 1) + (at < 0 && e.key === '[' ? 1 : 0)) % all.length]!
      setPointSel({ id: node.id, ...next })
      const pt = node.subpaths[next.sub]!.points[next.index]!
      announce(t('draw.canvas.pointAt', { n: all.indexOf(next) + 1, total: all.length, x: Math.round(node.x + pt.x), y: Math.round(node.y + pt.y), kind: isSmooth(pt) ? t('draw.canvas.pointSmooth') : t('draw.canvas.pointCorner') }))
      return true
    }
    if (!pointSel) return false
    const step = e.shiftKey ? 10 : 1
    const arrows: Record<string, Vec> = { ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 }, ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step } }
    const d = arrows[e.key]
    if (d) {
      const subpaths = node.subpaths.map((sp, i) => (i === pointSel.sub ? { ...sp, points: sp.points.map((pt, j) => (j === pointSel.index ? { ...pt, x: pt.x + d.x, y: pt.y + d.y } : pt)) } : sp))
      commit([{ type: 'set', id: node.id, props: normalizePath(node.x, node.y, subpaths) }], t('draw.action.editPoints'), `nudge-point:${node.id}`)
      return true
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      const sp = node.subpaths[pointSel.sub]!
      if (sp.points.length <= 2 && node.subpaths.length === 1) {
        commit([{ type: 'delete', id: node.id }], t('draw.action.delete'))
        setPointEdit(null)
      } else {
        const subpaths = node.subpaths
          .map((x, i) => (i === pointSel.sub ? { ...x, points: x.points.filter((_, j) => j !== pointSel.index) } : x))
          .filter(x => x.points.length > 0)
        commit([{ type: 'set', id: node.id, props: normalizePath(node.x, node.y, subpaths) }], t('draw.action.editPoints'))
      }
      setPointSel(null)
      announce(t('draw.canvas.pointDeleted'))
      return true
    }
    if (e.key.toLowerCase() === 'c' && !e.metaKey && !e.ctrlKey) {
      // Toggle smooth and corner
      const pt = node.subpaths[pointSel.sub]!.points[pointSel.index]!
      const smooth = isSmooth(pt)
      const updated = smooth ? { x: pt.x, y: pt.y } : { ...pt, in: { x: -20, y: 0 }, out: { x: 20, y: 0 } }
      const subpaths = node.subpaths.map((sp, i) => (i === pointSel.sub ? { ...sp, points: sp.points.map((x, j) => (j === pointSel.index ? updated : x)) } : sp))
      commit([{ type: 'set', id: node.id, props: normalizePath(node.x, node.y, subpaths) }], t('draw.action.editPoints'))
      announce(smooth ? t('draw.canvas.pointCorner') : t('draw.canvas.pointSmooth'))
      return true
    }
    return false
  }

  function canvasKey(e: React.KeyboardEvent): boolean {
    const mod = e.metaKey || e.ctrlKey
    const current = docRef.current
    // Tools, while the canvas has focus
    if (!mod && !e.altKey && !e.shiftKey) {
      const tools: Record<string, Tool> = { v: 'select', h: 'hand', f: 'frame', r: 'rect', o: 'ellipse', l: 'line', p: 'pen', t: 'text' }
      const next = tools[e.key.toLowerCase()]
      if (next) {
        setTool(next)
        announce(t(`draw.tool.${next}`))
        return true
      }
    }
    // Zoom
    if (!mod && (e.key === '=' || e.key === '+')) { setViewport(v => zoomAbout(v, center(), 1.25)); return true }
    if (!mod && e.key === '-') { setViewport(v => zoomAbout(v, center(), 0.8)); return true }
    if (!mod && e.key === '0') { fitTo(page.children); return true }
    if (!mod && e.key === '1') { setViewport(v => zoomAbout(v, center(), 1 / v.zoom)); return true }
    if (!mod && e.key === '2' && selection.length) { fitTo(selection); return true }

    // A shape tool with Return makes the shape in the middle of the view
    if (e.key === 'Enter' && tool !== 'select' && tool !== 'hand' && tool !== 'pen') {
      const c = toPage(viewport, center())
      createShape(tool, null, { x: Math.round(c.x - 50), y: Math.round(c.y - 50) }, c)
      return true
    }

    if (e.key === 'Escape') {
      if (tool !== 'select') { setTool('select'); announce(t('draw.tool.select')); return true }
      const parents = [...new Set(selection.map(id => getNode(current, id)?.parent))].filter((p): p is string => !!p && !!getNode(current, p))
      if (parents.length === 1) { select(parents); announceSelection(parents); return true }
      if (selection.length) { select([]); announce(t('draw.canvas.nothingSelected')); return true }
      return false
    }

    if (e.key === 'Enter' && selection.length === 1) {
      const node = getNode(current, selection[0]!)
      if (!node) return false
      if (node.type === 'text') { startEditing(node.id, false); return true }
      if (node.type === 'path') { setPointEdit(node.id); setPointSel(null); announce(t('draw.canvas.pointEditOn')); return true }
      if (isContainer(node) && node.children.length) { select([...node.children]); announce(t('draw.canvas.selectedCount', { count: node.children.length })); return true }
      return false
    }

    // [ and ] walk through the layers beside the selection (or the page's, with nothing selected)
    if (!mod && (e.key === '[' || e.key === ']')) {
      const parent = selection.length ? getNode(current, selection[0]!)?.parent ?? pageId : pageId
      const list = getPage(current, parent)?.children ?? (getNode(current, parent) as { children?: string[] } | undefined)?.children ?? []
      if (!list.length) return true
      const i = selection.length ? list.indexOf(selection[0]!) : -1
      // ] goes up the stack (towards the front), [ down
      const next = list[(i + (e.key === ']' ? 1 : list.length - 1) + (i < 0 && e.key === '[' ? 1 : 0)) % list.length]!
      select([next])
      announceSelection([next])
      return true
    }

    // Arrows: move (Shift 10), Option resizes; with nothing selected they pan
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] as [number, number] | undefined
    if (arrow && !mod) {
      const step = e.shiftKey ? 10 : 1
      if (selection.length === 0) {
        setViewport(v => ({ ...v, x: v.x - arrow[0] * 40, y: v.y - arrow[1] * 40 }))
        return true
      }
      const flow = selection.length === 1 && isInFlow(current, selection[0]!) ? getNode(current, getNode(current, selection[0]!)!.parent) : undefined
      if (flow?.type === 'frame' && flow.layout && !e.altKey) {
        // In an auto-layout frame, arrows along its direction move the layer earlier or later in the flow
        const step1 = flow.layout.direction === 'row' ? arrow[0] : arrow[1]
        if (step1 === 0) return true
        const from = flow.children.indexOf(selection[0]!)
        const to = Math.max(0, Math.min(flow.children.length - 1, from + step1))
        if (to !== from) {
          commit([{ type: 'move', id: selection[0]!, parent: flow.id, index: to }], t('draw.action.order'))
          announce(t('draw.canvas.flowPosition', { n: to + 1, total: flow.children.length, name: flow.name }))
        }
        return true
      }
      if (e.altKey) {
        const ops: Op[] = topmostOf(current, selection).flatMap(id => {
          const n = getNode(current, id)!
          if (n.locked) return []
          return [{ type: 'set', id, props: { width: Math.max(1, n.width + arrow[0] * step), height: Math.max(1, n.height + arrow[1] * step) } } as Op]
        })
        commit(ops, t('draw.action.resize'), 'key-resize')
      } else {
        commit(moveBy(current, selection, arrow[0] * step, arrow[1] * step), t('draw.action.move'), 'key-move')
      }
      announceSoon(selection)
      return true
    }
    return false
  }

  // Announce after a burst of nudges settles, not on every key
  const announceTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  function announceSoon(ids: string[]) {
    if (announceTimer.current) clearTimeout(announceTimer.current)
    announceTimer.current = setTimeout(() => {
      endGesture()
      announceSelection(ids, docRef.current)
    }, 400)
  }

  function announceSelection(ids: string[], d: Drawing = docRef.current) {
    if (ids.length === 1) {
      const n = getNode(d, ids[0]!)
      if (n) announce(describeLayer(t, d, n))
    } else if (ids.length > 1) {
      announce(t('draw.canvas.selectedCount', { count: ids.length }))
    }
  }

  function center(): Vec {
    return { x: size.width / 2, y: size.height / 2 }
  }

  function fitTo(ids: readonly string[]) {
    const b = unionBounds(docRef.current, ids)
    if (!b) {
      setViewport({ x: 80, y: 80, zoom: 1 })
      return
    }
    const pad = 64
    const zoom = Math.min((size.width - pad * 2) / Math.max(b.width, 1), (size.height - pad * 2) / Math.max(b.height, 1), 8)
    setViewport({ zoom, x: size.width / 2 - (b.x + b.width / 2) * zoom, y: size.height / 2 - (b.y + b.height / 2) * zoom })
  }

  // First open of a page: fit what's on it
  const fitted = React.useRef(new Set<string>())
  React.useEffect(() => {
    if (fitted.current.has(pageId) || size.width < 50) return
    fitted.current.add(pageId)
    if (page.children.length) fitTo(page.children)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId, size.width])

  // Let the editor's toolbar zoom through the same functions
  React.useImperativeHandle(zoomRef, () => ({ fitAll: () => fitTo(page.children), fitSelection: () => fitTo(selection), zoomBy: (f: number) => setViewport(v => zoomAbout(v, center(), f)), actualSize: () => setViewport(v => zoomAbout(v, center(), 1 / v.zoom)) }))

  // ---- Render ----
  const g = gesture.current
  const createPreview = g?.kind === 'create' ? rectOf(g.start, g.current) : null
  const marquee = g?.kind === 'marquee' ? rectOf(g.start, g.current) : null
  const pathNode = pointEdit ? getNode(doc, pointEdit) as PathNode | undefined : undefined
  const penNode = pen ? getNode(doc, pen.id) as PathNode | undefined : undefined
  const editingNode = editing ? getNode(doc, editing.id) as TextNode | undefined : undefined
  const cursor = spaceHeld || tool === 'hand' ? (g?.kind === 'pan' ? 'grabbing' : 'grab') : tool === 'select' ? 'default' : 'crosshair'

  return (
    <div
      ref={root}
      tabIndex={0}
      role="group"
      aria-roledescription={t('draw.canvas.roleDescription')}
      aria-label={doc.name}
      aria-describedby="draw-canvas-help"
      className="relative h-full w-full overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus"
      style={{ background: page.background, cursor, touchAction: 'none', ...overlayVars(page.background) } as React.CSSProperties}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={() => setHover(null)}
      onDoubleClick={onDblClick}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={() => setSpaceHeld(false)}
    >
      <svg aria-hidden="true" className="absolute inset-0 h-full w-full" style={{ pointerEvents: 'none' }}>
        <g transform={`translate(${viewport.x} ${viewport.y}) scale(${viewport.zoom})`}>
          <PageContent ids={page.children} ctx={ctx} />
        </g>
      </svg>

      {/* Overlay, in screen space */}
      <svg aria-hidden="true" className="absolute inset-0 h-full w-full" style={{ pointerEvents: 'none' }}>
        {frameLabels.map(l => (
          <text key={l.id} x={l.x} y={l.y} fontSize={11} className="draw-frame-label" fill={selection.includes(l.id) ? 'var(--draw-accent)' : 'var(--draw-label)'}>{l.name}</text>
        ))}
        {hover && !selection.includes(hover) && getNode(doc, hover) && (
          <polygon points={worldCorners(doc, hover).map(p => toScreen(viewport, p)).map(p => `${p.x},${p.y}`).join(' ')} fill="none" stroke="var(--draw-accent)" strokeWidth={1.5} />
        )}
        {selection.map(id => getNode(doc, id) && (
          <polygon key={id} points={worldCorners(doc, id).map(p => toScreen(viewport, p)).map(p => `${p.x},${p.y}`).join(' ')} fill="none" stroke="var(--draw-accent)" strokeWidth={1} />
        ))}
        {selBox && !editing && !pointEdit && tool === 'select' && (
          <>
            {!selBox.single && <polygon points={selBox.corners.map(p => `${p.x},${p.y}`).join(' ')} fill="none" stroke="var(--draw-accent)" strokeWidth={1} strokeDasharray="4 3" />}
            {handlePoints(selBox.corners).map(([h, p]) => (
              <rect key={h} x={p.x - HANDLE_DRAWN / 2} y={p.y - HANDLE_DRAWN / 2} width={HANDLE_DRAWN} height={HANDLE_DRAWN} rx={1.5} fill="var(--draw-handle-fill)" stroke="var(--draw-accent)" strokeWidth={1.5} />
            ))}
          </>
        )}
        {guides.map((gd, i) => {
          const a = toScreen(viewport, gd.axis === 'x' ? { x: gd.at, y: gd.from } : { x: gd.from, y: gd.at })
          const b = toScreen(viewport, gd.axis === 'x' ? { x: gd.at, y: gd.to } : { x: gd.to, y: gd.at })
          return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--draw-guide)" strokeWidth={1} />
        })}
        {marquee && (() => {
          const a = toScreen(viewport, marquee)
          return <rect x={a.x} y={a.y} width={marquee.width * viewport.zoom} height={marquee.height * viewport.zoom} fill="var(--draw-accent-tint)" stroke="var(--draw-accent)" strokeWidth={1} />
        })()}
        {createPreview && (() => {
          const a = toScreen(viewport, createPreview)
          return g?.kind === 'create' && g.tool === 'line'
            ? (() => { const s0 = toScreen(viewport, g.start); const s1 = toScreen(viewport, g.current); return <line x1={s0.x} y1={s0.y} x2={s1.x} y2={s1.y} stroke="var(--draw-accent)" strokeWidth={1.5} /> })()
            : <rect x={a.x} y={a.y} width={createPreview.width * viewport.zoom} height={createPreview.height * viewport.zoom} rx={g?.kind === 'create' && g.tool === 'ellipse' ? 9999 : 0} fill="none" stroke="var(--draw-accent)" strokeWidth={1.5} />
        })()}
        {penNode && pointer && (() => {
          const sp = penNode.subpaths[penNode.subpaths.length - 1]!
          const last = sp.points[sp.points.length - 1]!
          const a = toScreen(viewport, applyMatrix(worldMatrix(doc, penNode.id), last))
          const b = toScreen(viewport, pointer)
          return <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--draw-accent)" strokeWidth={1} strokeDasharray="4 3" />
        })()}
        {(pathNode ?? penNode) && pointsOf((pathNode ?? penNode)!).map(entry => {
          const active = pointSel && pointSel.sub === entry.sub && pointSel.index === entry.index
          return (
            <g key={`${entry.sub}:${entry.index}`}>
              {entry.in && <line x1={entry.anchor.x} y1={entry.anchor.y} x2={entry.in.x} y2={entry.in.y} stroke="var(--draw-accent)" strokeWidth={1} />}
              {entry.out && <line x1={entry.anchor.x} y1={entry.anchor.y} x2={entry.out.x} y2={entry.out.y} stroke="var(--draw-accent)" strokeWidth={1} />}
              {entry.in && <circle cx={entry.in.x} cy={entry.in.y} r={3.5} fill="var(--draw-handle-fill)" stroke="var(--draw-accent)" strokeWidth={1.5} />}
              {entry.out && <circle cx={entry.out.x} cy={entry.out.y} r={3.5} fill="var(--draw-handle-fill)" stroke="var(--draw-accent)" strokeWidth={1.5} />}
              <rect x={entry.anchor.x - 4} y={entry.anchor.y - 4} width={8} height={8} transform={`rotate(45 ${entry.anchor.x} ${entry.anchor.y})`} fill={active ? 'var(--draw-accent)' : 'var(--draw-handle-fill)'} stroke="var(--draw-accent)" strokeWidth={1.5} />
            </g>
          )
        })}
        {paintHandles && (
          <g>
            {paintHandles.ellipse && (() => {
              const { c, a, b } = paintHandles.ellipse
              return <ellipse cx={c.x} cy={c.y} rx={Math.hypot(a.x - c.x, a.y - c.y)} ry={Math.hypot(b.x - c.x, b.y - c.y)} fill="none" stroke="var(--draw-accent)" strokeWidth={1} strokeDasharray="4 3" />
            })()}
            {paintHandles.lines.map(([a, b], i) => <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--draw-handle-fill)" strokeWidth={3} />)}
            {paintHandles.lines.map(([a, b], i) => <line key={`l${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--draw-accent)" strokeWidth={1} />)}
            {paintHandles.handles.map((ph, i) => (
              <circle key={i} cx={ph.at.x} cy={ph.at.y} r={6} fill={ph.color} stroke="var(--draw-handle-fill)" strokeWidth={2} />
            ))}
            {paintHandles.handles.map((ph, i) => (
              <circle key={`o${i}`} cx={ph.at.x} cy={ph.at.y} r={7.5} fill="none" stroke="var(--draw-accent)" strokeWidth={1} />
            ))}
          </g>
        )}
      </svg>

      {editingNode && (
        <TextEditor
          node={editingNode}
          doc={doc}
          viewport={viewport}
          rotation={worldRotation(doc, editingNode.id)}
          label={t('draw.canvas.textField', { name: editingNode.name })}
          onChange={text => commit([{ type: 'set', id: editingNode.id, props: { text } }], t('draw.action.editText'), `text:${editingNode.id}`)}
          onDone={stopEditing}
        />
      )}

      <p id="draw-canvas-help" className="sr-only">{t('draw.canvas.help')}</p>
      <p role="status" aria-live="polite" className="sr-only">{editor.announcement}</p>
    </div>
  )
}

function TextEditor({ node, doc, viewport, rotation, label, onChange, onDone }: {
  node: TextNode
  doc: Drawing
  viewport: { x: number; y: number; zoom: number }
  rotation: number
  label: string
  onChange: (text: string) => void
  onDone: () => void
}) {
  const ref = React.useRef<HTMLTextAreaElement>(null)
  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus()
    el.select()
  }, [])
  const tl = toScreen(viewport, worldCorners(doc, node.id)[0])
  const fill = node.fills[0]
  return (
    <textarea
      ref={ref}
      aria-label={label}
      value={node.text}
      spellCheck
      onChange={e => onChange(e.target.value)}
      onBlur={onDone}
      onPointerDown={e => e.stopPropagation()}
      onKeyDown={e => {
        e.stopPropagation()
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
          e.preventDefault()
          onDone()
        }
      }}
      className="absolute resize-none overflow-hidden border-0 bg-transparent p-0 outline outline-1 outline-[var(--draw-accent)]"
      style={{
        left: tl.x,
        top: tl.y,
        width: Math.max(node.width, 20) * viewport.zoom + 4,
        height: Math.max(node.height, node.fontSize * node.lineHeight) * viewport.zoom,
        font: cssFont({ ...node, fontSize: node.fontSize * viewport.zoom }),
        lineHeight: node.lineHeight,
        letterSpacing: node.letterSpacing * viewport.zoom,
        textAlign: node.align,
        color: fill ? representativeColor(fill) : 'inherit',
        whiteSpace: node.sizing === 'auto-width' ? 'pre' : 'pre-wrap',
        transform: rotation ? `rotate(${rotation}deg)` : undefined,
        transformOrigin: '0 0',
      }}
    />
  )
}

/**
 * The overlay's colours, chosen against the page's own background (which can be any colour), so
 * selection, guides and labels keep at least 3:1 (1.4.11) and labels 4.5:1 (1.4.3).
 */
function overlayVars(background: string): Record<string, string> {
  const dark = luminance(hexToRgb(background)) < 0.3
  return {
    '--draw-accent': dark ? '#4da3ff' : '#0b62c0',
    '--draw-accent-tint': dark ? 'rgb(77 163 255 / 0.14)' : 'rgb(11 98 192 / 0.08)',
    '--draw-handle-fill': dark ? '#1f1e1b' : '#ffffff',
    '--draw-guide': dark ? '#ff6b9d' : '#c4185a',
    '--draw-label': dark ? '#d9d6cc' : '#55534d',
  }
}

function rectOf(a: Vec, b: Vec) {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) }
}

function handlePoints(corners: Vec[]): [string, Vec][] {
  const [nw, ne, se, sw] = corners as [Vec, Vec, Vec, Vec]
  const mid = (a: Vec, b: Vec) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  return [['nw', nw], ['ne', ne], ['se', se], ['sw', sw], ['n', mid(nw, ne)], ['e', mid(ne, se)], ['s', mid(se, sw)], ['w', mid(sw, nw)]]
}

function insidePolygon(p: Vec, poly: Vec[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!
    const b = poly[j]!
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

export function zoomAbout(v: { x: number; y: number; zoom: number }, s: Vec, factor: number) {
  const zoom = Math.min(64, Math.max(0.02, v.zoom * factor))
  const k = zoom / v.zoom
  return { zoom, x: s.x - (s.x - v.x) * k, y: s.y - (s.y - v.y) * k }
}

function snapAngle(from: Vec, to: Vec): Vec {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const len = Math.hypot(dx, dy)
  const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4)
  return { x: from.x + Math.cos(a) * len, y: from.y + Math.sin(a) * len }
}

function isSmooth(pt: { in?: Vec; out?: Vec }): boolean {
  if (!pt.in || !pt.out) return false
  return Math.abs(pt.in.x + pt.out.x) < 0.01 && Math.abs(pt.in.y + pt.out.y) < 0.01
}

/** The opposite handle, pointing away from `moved`, keeping its own length */
function mirror(moved: Vec, other: Vec): Vec {
  const len = Math.hypot(other.x, other.y)
  const m = Math.hypot(moved.x, moved.y) || 1
  return { x: (-moved.x / m) * len, y: (-moved.y / m) * len }
}

export interface CanvasZoom {
  fitAll: () => void
  fitSelection: () => void
  zoomBy: (factor: number) => void
  actualSize: () => void
}
