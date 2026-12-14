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
  addEdge, addVertex, edgeNear, edgesBetween, faceAt, faces, handleOf, isSmoothVertex, moveVertices, networkFromSubpaths,
  afterNewEdge, isFaceFilled, removeVertices, sameLoop, setFaceFilled, setHandle, splitEdge, toggleSmooth,
  type Drawing, type EdgeEndName, type Face, type Guide, type Handle, type NodeProps, type Op, type PathNode, type TextNode, type Vec,
  type VectorNetwork, arrowSubpaths, brushedStroke, freehandSubpath, measureBetween, polygonPoints, starPoints, worldBounds,
  textDecorationValue, textOffsetY, sortedStops,
} from '@craft-agent/draw'
import { PageContent, type RenderContext } from './NodeView'
import { HANDLE_DRAWN, HANDLE_REACH, ROTATE_REACH, deeperPick, hitAt, pickFromHit, toPage, toScreen } from './gestures'
import { cssFont, layoutText } from './text-layout'

const TEXT_TRANSFORM = { upper: 'uppercase', lower: 'lowercase', title: 'capitalize' } as const
import type { DrawingEditor, ShapeTool, Tool } from './useDrawingEditor'
import { describeLayer } from './describe'
import { distance, faceBox, linesAt, screenPoints } from './vector-edit'

const SNAP_PX = 6
const DRAG_START_PX = 3
/** How close the pen has to come to a point or line of its path to join it, in screen pixels */
const PEN_JOIN_PX = 8
/** How far a pencil stroke may stray from the line it's simplified to, in screen pixels */
const PENCIL_TOLERANCE_PX = 1.5
/** Default sides and points for the polygon and star tools, as in Figma */
const POLYGON_SIDES = 3
const STAR_POINTS = 5

type Gesture =
  | { kind: 'pan'; start: Vec; origin: { x: number; y: number } }
  | { kind: 'marquee'; start: Vec; current: Vec; scope: string; base: string[]; additive: boolean }
  | { kind: 'move'; start: Vec; startScreen: Vec; doc: Drawing; ids: string[]; key: string; started: boolean; altCopy: boolean }
  | { kind: 'resize'; handle: Handle; doc: Drawing; ids: string[]; key: string }
  | { kind: 'rotate'; doc: Drawing; ids: string[]; key: string; center: Vec; startAngle: number }
  | { kind: 'create'; tool: ShapeTool; start: Vec; current: Vec; startScreen: Vec }
  // The pencil: every pointer position, in page units, until it lifts
  | { kind: 'pencil'; points: Vec[] }
  // Dragging just after the pen placed a vertex pulls out its handles (`edge` is the one arriving at it)
  | { kind: 'pen-handle'; id: string; vertex: number; edge: number | null; key: string }
  | { kind: 'point'; id: string; target: PointTarget; moving: number[]; doc: Drawing; start: Vec; key: string }
  | { kind: 'paint'; id: string; index: number; handle: PaintHandle['handle']; key: string }

/** A draggable handle of the fill being edited on the canvas, in screen space */
interface PaintHandle {
  handle: 'from' | 'to' | 'center' | 'rx' | 'ry' | 'angle' | 'crop-move' | 'crop-size' | number
  at: Vec
  color: string
}

/** How far from the centre an angular gradient's angle handle sits, in the layer's units */
function angleReach(node: { width: number; height: number }): number {
  return Math.max(12, Math.min(node.width, node.height) * 0.35)
}

/** What a point-editing drag holds: vertices (moving all of `moving`), or one handle of an edge */
type PointTarget = { vertex: number } | { edge: number; end: EdgeEndName }

/** The picked vertices of the path whose points are being edited */
export interface PointSelection {
  id: string
  vertices: number[]
}

/** The pen's path in progress: the vertex it draws from, and the handle a drag pulled out for the next line */
interface PenState {
  id: string
  key: string
  from: number | null
  out?: Vec
  /** True when the pen made this path (so finishing with no lines drops it) */
  created: boolean
}

interface Props {
  editor: DrawingEditor
  /** Called with a new layer's id after a shape tool makes it */
  onCreated: (id: string) => void
  pointEdit: string | null
  setPointEdit: (id: string | null) => void
  /** The toolbar's handle on the canvas's zoom */
  zoomRef: React.Ref<CanvasZoom>
  /**
   * Dev Mode: the canvas only selects and measures. Nothing moves, resizes or gets created, and
   * hovering a layer shows its distances from the selection (redlines) without holding Option.
   */
  inspect?: boolean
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

export function DrawCanvas({ editor, onCreated, pointEdit, setPointEdit, zoomRef, inspect = false }: Props) {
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
  // Option held: redlines from the selection to the layer under the pointer, as in Figma
  const [altHeld, setAltHeld] = React.useState(false)
  const [editing, setEditing] = React.useState<{ id: string; isNew: boolean } | null>(null)
  const [pen, setPen] = React.useState<PenState | null>(null)
  const [pointSel, setPointSel] = React.useState<PointSelection | null>(null)
  // Filling areas of the path being edited (B); `face` is the one picked with ] and [
  const [bucket, setBucket] = React.useState<{ face: number | null } | null>(null)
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

  React.useEffect(() => {
    if (!pointEdit) setBucket(null)
  }, [pointEdit])

  /** The closed areas of the path being edited, while filling them */
  const bucketFaces = React.useMemo(() => {
    const node = pointEdit && bucket ? getNode(doc, pointEdit) : undefined
    return node?.type === 'path' ? faces(node) : []
  }, [doc, pointEdit, bucket])

  const ctx: RenderContext = React.useMemo(() => ({ doc, assets: editor.assets, editingText: editing?.id ?? null, showGrids: editor.showGrids }), [doc, editor.assets, editing, editor.showGrids])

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
    if (!node || !f || f.type === 'solid' || f.type === 'pattern') return null
    const m = worldMatrix(doc, node.id)
    const at = (fx: number, fy: number) => toScreen(viewport, applyMatrix(m, { x: fx * node.width, y: fy * node.height }))
    if (f.type === 'linear') {
      const a = at(f.from.x, f.from.y)
      const b = at(f.to.x, f.to.y)
      const st = [...f.stops].sort((x, y) => x.offset - y.offset)
      return { handles: [{ handle: 'from', at: a, color: st[0]!.color }, { handle: 'to', at: b, color: st[st.length - 1]!.color }], lines: [[a, b]] }
    }
    if (f.type === 'radial' || f.type === 'diamond') {
      const c = at(f.center.x, f.center.y)
      const rx = at(f.center.x + f.radius.x, f.center.y)
      const ry = at(f.center.x, f.center.y + f.radius.y)
      const st = sortedStops(f.stops)
      // A diamond's tips are the handles too; only a radial gets the ellipse drawn through them
      return {
        handles: [{ handle: 'center', at: c, color: st[0]!.color }, { handle: 'rx', at: rx, color: st[st.length - 1]!.color }, { handle: 'ry', at: ry, color: st[st.length - 1]!.color }],
        lines: [[c, rx], [c, ry]],
        ellipse: f.type === 'radial' ? { c, a: rx, b: ry } : undefined,
      }
    }
    if (f.type === 'angular') {
      const c = at(f.center.x, f.center.y)
      const reach = angleReach(node)
      const r = (f.angle * Math.PI) / 180
      const tip = at(f.center.x + (Math.sin(r) * reach) / Math.max(node.width, 1e-6), f.center.y - (Math.cos(r) * reach) / Math.max(node.height, 1e-6))
      const st = sortedStops(f.stops)
      return { handles: [{ handle: 'center', at: c, color: st[0]!.color }, { handle: 'angle', at: tip, color: st[0]!.color }], lines: [[c, tip]] }
    }
    if (f.type === 'image') {
      if (f.mode !== 'crop' || !f.crop) return null
      const a = at(f.crop.x, f.crop.y)
      const b = at(f.crop.x + f.crop.width, f.crop.y + f.crop.height)
      return { handles: [{ handle: 'crop-move', at: a, color: '#ffffff' }, { handle: 'crop-size', at: b, color: '#ffffff' }], lines: [[a, b]] }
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
  function paintDrag(g: Extract<Gesture, { kind: 'paint' }>, p: Vec, shift = false) {
    const node = getNode(docRef.current, g.id)
    const f = node?.fills[g.index]
    if (!node || !f || f.type === 'solid' || f.type === 'pattern') return
    const l = applyMatrix(invert(worldMatrix(docRef.current, node.id)), p)
    const q = (n: number) => Math.round(n * 10000) / 10000
    const fx = q(l.x / Math.max(node.width, 1e-6))
    const fy = q(l.y / Math.max(node.height, 1e-6))
    let next = f
    if (f.type === 'linear' && (g.handle === 'from' || g.handle === 'to')) next = { ...f, [g.handle]: { x: fx, y: fy } }
    else if (f.type === 'angular') {
      if (g.handle === 'center') next = { ...f, center: { x: fx, y: fy } }
      if (g.handle === 'angle') {
        const dx = l.x - f.center.x * node.width
        const dy = l.y - f.center.y * node.height
        // Shift snaps to 15° like rotation does
        let deg = (Math.atan2(dx, -dy) * 180) / Math.PI
        if (shift) deg = Math.round(deg / 15) * 15
        next = { ...f, angle: Math.round(deg * 100) / 100 }
      }
    } else if (f.type === 'image' && f.mode === 'crop' && f.crop) {
      const c = f.crop
      if (g.handle === 'crop-move') next = { ...f, crop: { ...c, x: fx, y: fy } }
      if (g.handle === 'crop-size') {
        // The image keeps its proportions: width from the pointer, height from the image's aspect
        const w = Math.max(0.05, fx - c.x)
        const h = (w * node.width) / Math.max(f.aspect, 1e-6) / Math.max(node.height, 1e-6)
        next = { ...f, crop: { ...c, width: q(w), height: q(h) } }
      }
    } else if (f.type === 'radial' || f.type === 'diamond') {
      if (g.handle === 'center') next = { ...f, center: { x: fx, y: fy } }
      if (g.handle === 'rx') next = { ...f, radius: { ...f.radius, x: Math.max(0.01, Math.abs(fx - f.center.x)) } }
      if (g.handle === 'ry') next = { ...f, radius: { ...f.radius, y: Math.max(0.01, Math.abs(fy - f.center.y)) } }
    } else if (f.type === 'mesh' && typeof g.handle === 'number') {
      next = { ...f, points: f.points.map((pt, i) => (i === g.handle ? { ...pt, x: fx, y: fy } : pt)) }
    }
    commit([{ type: 'set', id: node.id, props: { fills: node.fills.map((x, i) => (i === g.index ? next : x)) } }], t('draw.action.fill'), g.key)
  }

  function handleAt(p: Vec): { kind: 'resize'; handle: Handle } | { kind: 'rotate' } | null {
    if (!selBox || tool !== 'select' || pointEdit || inspect) return null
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

    if (inspect) return inspectDown(s, p, e)
    if (tool === 'pen') return penDown(p, e)
    if (tool === 'pencil' || tool === 'brush') {
      gesture.current = { kind: 'pencil', points: [p] }
      force()
      return
    }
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

  /** Dev Mode's click: select (Shift adds), drill in with Cmd, never move */
  function inspectDown(s: Vec, p: Vec, e: React.PointerEvent) {
    const label = labelAt(s)
    const path = label ? [label] : hitAt(doc, pageId, p, viewport.zoom)
    if (!path) { select([]); return }
    const picked = pickFromHit(doc, path, selection, e.metaKey || e.ctrlKey)
    select(e.shiftKey ? (selection.includes(picked) ? selection.filter(i => i !== picked) : [...selection, picked]) : [picked])
    announceSelection([picked])
  }

  /** Double-click: edit a text, edit a path's points, or go one level into a group or frame */
  function onDblClick(e: React.MouseEvent) {
    if (inspect) {
      // Dev Mode goes one level deeper instead of editing
      const p = toPage(viewport, local(e))
      const path = hitAt(docRef.current, pageId, p, viewport.zoom)
      const deeper = path && selection[0] ? deeperPick(path, selection[0]) : null
      if (deeper) { select([deeper]); announceSelection([deeper]) }
      return
    }
    if (tool !== 'select' || editing) return
    const p = toPage(viewport, local(e))
    if (pointEdit && !bucket && insertPointAt(p)) return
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
    if (e.altKey !== altHeld) setAltHeld(e.altKey)
    const g = gesture.current
    if (!g) {
      if ((tool === 'select' || inspect) && !pointEdit) {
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
      case 'pencil': {
        const last = g.points[g.points.length - 1]!
        // Points closer than half a screen pixel add nothing but work
        if (Math.hypot(p.x - last.x, p.y - last.y) * viewport.zoom >= 0.5) g.points.push(p)
        force()
        return
      }
      case 'pen-handle':
        return penDrag(g, p, e.altKey)
      case 'point':
        return pointDrag(g, p, e.altKey)
      case 'paint':
        return paintDrag(g, p, e.shiftKey)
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
      case 'pencil':
        finishPencil(g.points, tool === 'brush')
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
  function createShape(kind: ShapeTool, box: { x: number; y: number; width: number; height: number } | null, from: Vec, to: Vec) {
    const current = docRef.current
    const parent = frameAt(current, pageId, from)
    const def = kind === 'frame' ? { width: 390, height: 844 } : kind === 'text' ? { width: 200, height: 24 } : { width: 100, height: 100 }
    const pageBox = box ?? { x: from.x, y: from.y, ...def }
    const inParent = boxUnder(current, parent, { ...pageBox, x: Math.round(pageBox.x), y: Math.round(pageBox.y), width: Math.max(1, Math.round(pageBox.width)), height: Math.max(1, Math.round(pageBox.height)) })
    const isPath = kind === 'line' || kind === 'arrow' || kind === 'polygon' || kind === 'star'
    const count = Object.values(current.nodes).filter(n => n.type === (isPath ? 'path' : kind)).length + 1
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
        const n = normalizePath(0, 0, networkFromSubpaths([{ closed: false, points: [{ x: startLocal.x, y: startLocal.y }, { x: endLocal.x, y: endLocal.y }] }]))
        Object.assign(node, n)
        break
      }
      case 'arrow': {
        const a = from
        const b = box ? to : { x: from.x + 100, y: from.y }
        node = make.path(parent, { x: 0, y: 0, width: 0, height: 0, name: t('draw.layer.arrowN', { n: count }) })
        const startLocal = boxUnder(current, parent, { x: a.x, y: a.y, width: 0, height: 0 })
        const endLocal = boxUnder(current, parent, { x: b.x, y: b.y, width: 0, height: 0 })
        // The head grows with the stroke so a thick arrow keeps its proportions
        const head = Math.max(10, node.strokes[0]!.width * 6)
        Object.assign(node, normalizePath(0, 0, networkFromSubpaths(arrowSubpaths(startLocal, endLocal, head))))
        break
      }
      case 'polygon':
      case 'star': {
        const pts = kind === 'polygon' ? polygonPoints(inParent.width, inParent.height, POLYGON_SIDES) : starPoints(inParent.width, inParent.height, STAR_POINTS)
        node = make.path(parent, { x: 0, y: 0, width: 0, height: 0, name: t(kind === 'polygon' ? 'draw.layer.polygonN' : 'draw.layer.starN', { n: count }) })
        const net = networkFromSubpaths([{ closed: true, points: pts.map(q => ({ x: q.x + inParent.x, y: q.y + inParent.y })) }])
        Object.assign(node, normalizePath(0, 0, net), { fills: [{ type: 'solid', color: '#d9d6cc', opacity: 1 }], strokes: [] })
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

  /** Lifts the pencil: the stroke, simplified and smoothed, becomes a path in the frame it started in */
  function finishPencil(points: Vec[], brushed = false) {
    if (points.length < 2) { force(); return }
    const current = docRef.current
    const parent = frameAt(current, pageId, points[0]!)
    const local = points.map(q => { const b = boxUnder(current, parent, { x: q.x, y: q.y, width: 0, height: 0 }); return { x: b.x, y: b.y } })
    const sub = freehandSubpath(local, PENCIL_TOLERANCE_PX / viewport.zoom)
    const count = Object.values(current.nodes).filter(n => n.type === 'path').length + 1
    const node = make.path(parent, { x: 0, y: 0, width: 0, height: 0, name: t(brushed ? 'draw.layer.brushN' : 'draw.layer.pencilN', { n: count }) })
    const style = editor.brushStyle
    node.strokes = brushed
      ? [{ ...node.strokes[0]!, paint: { type: 'solid', color: style.color, opacity: 1 }, width: style.width, brush: style.brush, ...(style.dynamic ? { dynamic: { wiggle: Math.max(2, style.width * 0.8), frequency: 4 } } : {}) }]
      : [{ ...node.strokes[0]!, width: 2 }]
    Object.assign(node, normalizePath(0, 0, networkFromSubpaths([sub])))
    // A closed loop drawn with the pencil is a line, not a shape: no fill until asked for
    node.regions = []
    const list = parent === pageId ? page.children : (getNode(current, parent) as { children: string[] }).children
    if (commit([{ type: 'create', nodes: [node], parent, index: list.length }], t(brushed ? 'draw.action.drawBrush' : 'draw.action.drawPencil'))) {
      select([node.id])
      announce(t('draw.canvas.pencilDone', { name: node.name }))
    }
    // The pencil stays the tool, as in Figma, so strokes can follow one another
  }

  // ---- Pen ----
  /** A page point in a layer's own coordinates */
  function toLocal(id: string, p: Vec, d: Drawing = docRef.current): Vec {
    return applyMatrix(invert(worldMatrix(d, id)), p)
  }

  /** Commits a path's new network, keeping its box snug around it */
  function commitNet(node: PathNode, net: VectorNetwork, label: string, key?: string, options?: { sticky?: boolean }) {
    return commit([{ type: 'set', id: node.id, props: normalizePath(node.x, node.y, net) }], label, key, options)
  }

  function penDown(p: Vec, e: React.PointerEvent) {
    const current = docRef.current
    let state = pen
    let node = state ? getNode(current, state.id) as PathNode | undefined : undefined
    // The pen, while a path's points are being edited, draws into that path from its picked point
    if (!node && pointEdit) {
      const target = getNode(current, pointEdit)
      if (target?.type === 'path' && !target.locked) {
        node = target
        const from = pointSel?.id === target.id && pointSel.vertices.length === 1 ? pointSel.vertices[0]! : null
        state = { id: target.id, key: gestureKey('pen'), from, created: false }
        setPen(state)
      }
    }
    if (!node || !state) {
      const parent = frameAt(current, pageId, p)
      const at = boxUnder(current, parent, { x: p.x, y: p.y, width: 0, height: 0 })
      const count = Object.values(current.nodes).filter(n => n.type === 'path').length + 1
      const made = make.path(parent, { x: at.x, y: at.y, width: 0, height: 0, name: t('draw.layer.pathN', { n: count }) })
      made.vertices = [{ x: 0, y: 0 }]
      const list = parent === pageId ? page.children : (getNode(current, parent) as { children: string[] }).children
      const key = gestureKey('pen')
      if (!commit([{ type: 'create', nodes: [made], parent, index: list.length }], t('draw.action.drawPath'), key, { sticky: true })) return
      setPen({ id: made.id, key, from: 0, created: true })
      select([made.id])
      gesture.current = { kind: 'pen-handle', id: made.id, vertex: 0, edge: null, key }
      announce(t('draw.canvas.penStarted'))
      return
    }

    const m = worldMatrix(current, node.id)
    const s = toScreen(viewport, p)
    const l = applyMatrix(invert(m), p)
    let net: VectorNetwork = node
    // Onto one of the path's points, or onto one of its lines (which puts a point there)
    let hit = net.vertices.findIndex((v, i) => i !== state.from && distance(toScreen(viewport, applyMatrix(m, v)), s) <= PEN_JOIN_PX)
    if (hit < 0) {
      const near = edgeNear(net, l, PEN_JOIN_PX / viewport.zoom)
      if (near) {
        const split = splitEdge(net, near.edge, near.t)
        net = split.net
        hit = split.vertex
      }
    }
    if (hit >= 0) {
      if (state.from === null) {
        // Starting a new line from a point that's already there: a branch
        if (net !== node) commitNet(node, net, t('draw.action.drawPath'), state.key, { sticky: true })
        setPen({ ...state, from: hit, out: undefined })
        gesture.current = { kind: 'pen-handle', id: node.id, vertex: hit, edge: null, key: state.key }
        announce(t('draw.canvas.penFrom', { n: hit + 1 }))
        return
      }
      if (state.out || edgesBetween(net, state.from, hit).length === 0) {
        const joined = addEdge(net, state.from, hit, state.out)
        net = afterNewEdge({ ...net, fillRule: node.fillRule }, joined.net, joined.edge)
      }
      commitNet(node, net, t('draw.action.drawPath'), state.key, { sticky: true })
      announce(t('draw.canvas.penJoined', { n: hit + 1 }))
      finishPen(state, true)
      return
    }

    // A new point, joined to the one before
    const fromV = state.from !== null ? net.vertices[state.from] : undefined
    const at = e.shiftKey && fromV ? snapAngle(fromV, l) : l
    const added = addVertex(net, { x: at.x, y: at.y })
    net = added.net
    let edge: number | null = null
    if (state.from !== null) {
      const joined = addEdge(net, state.from, added.vertex, state.out)
      net = joined.net
      edge = joined.edge
    }
    commitNet(node, net, t('draw.action.drawPath'), state.key, { sticky: true })
    setPen({ ...state, from: added.vertex, out: undefined })
    gesture.current = { kind: 'pen-handle', id: node.id, vertex: added.vertex, edge, key: state.key }
  }

  /** Dragging after placing a point pulls out its handles: smooth, or a corner with Option */
  function penDrag(g: Extract<Gesture, { kind: 'pen-handle' }>, p: Vec, corner: boolean) {
    const node = getNode(docRef.current, g.id) as PathNode | undefined
    const v = node?.vertices[g.vertex]
    if (!node || !v) return
    const l = toLocal(node.id, p)
    const out = { x: l.x - v.x, y: l.y - v.y }
    if (Math.hypot(out.x, out.y) * viewport.zoom < DRAG_START_PX) return
    setPen(s => (s && s.id === node.id ? { ...s, out } : s))
    const e = g.edge !== null ? node.edges[g.edge] : undefined
    if (e && !corner) commitNet(node, setHandle(node, g.edge!, e.b === g.vertex ? 'b' : 'a', { x: -out.x, y: -out.y }), t('draw.action.drawPath'), g.key, { sticky: true })
  }

  function finishPen(state: PenState | null = pen, joined = false) {
    setPen(null)
    if (!state) return
    const node = getNode(docRef.current, state.id) as PathNode | undefined
    if (node && state.created && node.edges.length === 0) {
      commit([{ type: 'delete', id: node.id }], t('draw.action.drawPath'), state.key, { sticky: true })
      announce(t('draw.canvas.penCancelled'))
    } else if (node) {
      select([node.id])
      if (!joined) announce(t('draw.canvas.penFinished', { count: node.vertices.length }))
    }
    endGesture()
    setTool('select')
  }

  // ---- Point editing ----
  function pointDown(p: Vec, e: React.PointerEvent): boolean {
    const node = pointEdit ? getNode(docRef.current, pointEdit) as PathNode | undefined : undefined
    if (!node || node.locked) return false
    const l = toLocal(node.id, p)
    if (bucket) {
      const face = faceAt(node, l)
      if (face) fillArea(node, face)
      else announce(t('draw.canvas.noArea'))
      return true
    }
    const s = toScreen(viewport, p)
    const sp = screenPoints(node, worldMatrix(docRef.current, node.id), viewport)
    const picked = pointSel?.id === node.id ? pointSel.vertices : []
    const start = (target: PointTarget, moving: number[]) => {
      gesture.current = { kind: 'point', id: node.id, target, moving, doc: docRef.current, start: p, key: gestureKey('point') }
    }
    const h = sp.handles.find(x => distance(x.at, s) <= HANDLE_REACH)
    if (h) {
      setPointSel({ id: node.id, vertices: [h.vertex] })
      start({ edge: h.edge, end: h.end }, [])
      return true
    }
    const v = sp.vertices.findIndex(x => distance(x, s) <= HANDLE_REACH)
    if (v >= 0) {
      if (e.shiftKey) {
        const vertices = picked.includes(v) ? picked.filter(x => x !== v) : [...picked, v]
        setPointSel({ id: node.id, vertices })
        announce(t('draw.canvas.pointsSelected', { count: vertices.length }))
        return true
      }
      const moving = picked.includes(v) ? picked : [v]
      setPointSel({ id: node.id, vertices: moving })
      start({ vertex: v }, moving)
      return true
    }
    // A line: picks both its ends, so dragging moves it
    const near = edgeNear(node, l, HANDLE_REACH / viewport.zoom)
    if (near) {
      const edge = node.edges[near.edge]!
      const moving = [...new Set([edge.a, edge.b])]
      setPointSel({ id: node.id, vertices: moving })
      start({ vertex: edge.a }, moving)
      return true
    }
    return false
  }

  function pointDrag(g: Extract<Gesture, { kind: 'point' }>, p: Vec, breakHandles: boolean) {
    const node = getNode(g.doc, g.id) as PathNode | undefined
    if (!node) return
    const a = toLocal(g.id, g.start, g.doc)
    const b = toLocal(g.id, p, g.doc)
    const d = { x: b.x - a.x, y: b.y - a.y }
    let net: VectorNetwork
    if ('vertex' in g.target) {
      net = moveVertices(node, g.moving, d)
    } else {
      const { edge, end } = g.target
      const e = node.edges[edge]!
      const h = handleOf(e, end) ?? { x: 0, y: 0 }
      const smooth = !breakHandles && isSmoothVertex(node, end === 'a' ? e.a : e.b)
      net = setHandle(node, edge, end, { x: h.x + d.x, y: h.y + d.y }, smooth)
    }
    commitNet(node, net, t('draw.action.editPoints'), g.key)
  }

  /** Double-click on a line while editing points: a new point there, on the curve */
  function insertPointAt(p: Vec): boolean {
    const node = pointEdit ? getNode(docRef.current, pointEdit) as PathNode | undefined : undefined
    if (!node || node.locked) return false
    const near = edgeNear(node, toLocal(node.id, p), HANDLE_REACH / viewport.zoom)
    if (!near) return false
    const split = splitEdge(node, near.edge, near.t)
    commitNet(node, split.net, t('draw.action.editPoints'))
    setPointSel({ id: node.id, vertices: [split.vertex] })
    announce(t('draw.canvas.pointAdded'))
    return true
  }

  /** Whether a closed area shows filled: it's in a region, and the path has a fill to show */
  function areaShows(node: PathNode, face: Face): boolean {
    return node.fills.length > 0 && isFaceFilled(node, face)
  }

  /**
   * Fills a closed area of the path, or empties it. A path with no fill gets one, and then only
   * this area takes it (closed areas the pen made earlier stay empty, as they looked).
   */
  function fillArea(node: PathNode, face: Face) {
    const filling = !areaShows(node, face)
    const net = filling && node.fills.length === 0
      ? setFaceFilled({ ...node, regions: [] }, face, true)
      : setFaceFilled(node, face, filling)
    const props: NodeProps = { ...normalizePath(node.x, node.y, net) }
    if (filling && node.fills.length === 0) props.fills = [{ type: 'solid', color: '#d9d6cc', opacity: 1 }]
    commit([{ type: 'set', id: node.id, props }], t('draw.action.fillArea'))
    announce(filling ? t('draw.canvas.areaFilled') : t('draw.canvas.areaEmptied'))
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
    if (e.key === 'Alt') setAltHeld(true)
    if (inspect) {
      // Dev Mode reads, never writes: only zoom, stepping through layers, Escape and Return to go deeper
      if (inspectKey(e)) e.preventDefault()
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
    if (e.key === 'Alt') setAltHeld(false)
  }

  /** Which way a [ or ] key steps (Shift with them types { and } on some layouts), or 0 */
  function stepKey(e: React.KeyboardEvent): number {
    if (e.metaKey || e.ctrlKey) return 0
    if (e.key === ']' || (e.shiftKey && e.code === 'BracketRight')) return 1
    if (e.key === '[' || (e.shiftKey && e.code === 'BracketLeft')) return -1
    return 0
  }

  function exitPointEdit() {
    setPointEdit(null)
    setPointSel(null)
    setBucket(null)
    announce(t('draw.canvas.pointEditOff'))
  }

  function announcePoint(node: PathNode, v: number, picked: number) {
    const pt = node.vertices[v]!
    const lines = linesAt(node, v)
    const kind = isSmoothVertex(node, v) ? t('draw.canvas.pointSmooth') : t('draw.canvas.pointCorner')
    let text = t('draw.canvas.pointAt', { n: v + 1, total: node.vertices.length, x: Math.round(node.x + pt.x), y: Math.round(node.y + pt.y), kind })
    if (lines > 2) text += `, ${t('draw.canvas.pointJoins', { count: lines })}`
    if (picked > 1) text += `. ${t('draw.canvas.pointsSelected', { count: picked })}`
    announce(text)
  }

  /**
   * Point editing keys: [ and ] pick a point (Shift adds it), arrows move the picked points, C
   * switches smooth and corner, J joins two, Delete removes, B fills areas, Escape leaves
   */
  function pointKey(e: React.KeyboardEvent): boolean {
    const node = getNode(docRef.current, pointEdit!) as PathNode | undefined
    if (!node) return false
    if (bucket) return bucketKey(e, node)
    const mod = e.metaKey || e.ctrlKey
    const key = e.key.toLowerCase()
    if (e.key === 'Escape') {
      exitPointEdit()
      return true
    }
    const picked = pointSel?.id === node.id ? pointSel.vertices.filter(v => v < node.vertices.length) : []
    const dir = stepKey(e)
    if (dir) {
      const total = node.vertices.length
      if (total === 0) return true
      const last = picked[picked.length - 1]
      const next = last === undefined ? (dir > 0 ? 0 : total - 1) : (last + dir + total) % total
      const vertices = e.shiftKey ? [...picked.filter(x => x !== next), next] : [next]
      setPointSel({ id: node.id, vertices })
      announcePoint(node, next, vertices.length)
      return true
    }
    if (key === 'b' && !mod && !e.altKey) {
      if (faces(node).length === 0) {
        announce(t('draw.canvas.noAreas'))
        return true
      }
      setBucket({ face: null })
      announce(t('draw.canvas.bucketOn'))
      return true
    }
    if (key === 'j' && !mod && !e.altKey) {
      if (picked.length !== 2) {
        announce(t('draw.canvas.joinNeedsTwo'))
        return true
      }
      const joined = addEdge(node, picked[0]!, picked[1]!)
      commitNet(node, afterNewEdge(node, joined.net, joined.edge), t('draw.action.editPoints'))
      announce(t('draw.canvas.pointsJoined'))
      return true
    }
    if (picked.length === 0) return false
    const step = e.shiftKey ? 10 : 1
    const arrows: Record<string, Vec> = { ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 }, ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step } }
    const d = arrows[e.key]
    if (d && !mod) {
      commitNet(node, moveVertices(node, picked, d), t('draw.action.editPoints'), `nudge-point:${node.id}`)
      return true
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      const net = removeVertices(node, picked)
      if (net.edges.length === 0) {
        commit([{ type: 'delete', id: node.id }], t('draw.action.delete'))
        setPointEdit(null)
      } else {
        commitNet(node, net, t('draw.action.editPoints'))
      }
      setPointSel(null)
      announce(t('draw.canvas.pointDeleted'))
      return true
    }
    if (key === 'c' && !mod && !e.altKey) {
      const between = picked.filter(v => linesAt(node, v) === 2)
      if (between.length === 0) {
        announce(t('draw.canvas.smoothNeedsTwo'))
        return true
      }
      const net = between.reduce<VectorNetwork>((n, v) => toggleSmooth(n, v), node)
      commitNet(node, net, t('draw.action.editPoints'))
      announce(isSmoothVertex(net, between[0]!) ? t('draw.canvas.pointSmooth') : t('draw.canvas.pointCorner'))
      return true
    }
    return false
  }

  /** Filling areas from the keyboard: ] and [ go through them, Return fills or empties, Escape or B stops */
  function bucketKey(e: React.KeyboardEvent, node: PathNode): boolean {
    if (e.key === 'Escape' || (e.key.toLowerCase() === 'b' && !e.metaKey && !e.ctrlKey)) {
      setBucket(null)
      announce(t('draw.canvas.bucketOff'))
      return true
    }
    const list = bucketFaces
    const dir = stepKey(e)
    if (dir) {
      if (list.length === 0) {
        announce(t('draw.canvas.noAreas'))
        return true
      }
      const cur = bucket?.face ?? null
      const next = cur === null ? (dir > 0 ? 0 : list.length - 1) : (cur + dir + list.length) % list.length
      setBucket({ face: next })
      const f = list[next]!
      const b = faceBox(f)
      const state = areaShows(node, f) ? t('draw.canvas.areaStateFilled') : t('draw.canvas.areaStateEmpty')
      announce(t('draw.canvas.areaAt', {
        n: next + 1, total: list.length, state,
        w: Math.round(b.width), h: Math.round(b.height), x: Math.round(node.x + b.x), y: Math.round(node.y + b.y),
      }))
      return true
    }
    if (e.key === 'Enter') {
      const f = bucket?.face != null ? list[bucket.face] : undefined
      if (f) fillArea(node, f)
      else announce(t('draw.canvas.bucketOn'))
      return true
    }
    return false
  }

  function inspectKey(e: React.KeyboardEvent): boolean {
    const mod = e.metaKey || e.ctrlKey
    if (e.key.startsWith('Arrow') || (!mod && e.key.toLowerCase() === 't') || (!mod && e.key === 'Delete') || e.key === 'Backspace') return false
    if (e.key === 'Enter' && selection.length === 1) {
      const node = getNode(docRef.current, selection[0]!)
      if (node && isContainer(node) && node.children.length) { select([...node.children]); announce(t('draw.canvas.selectedCount', { count: node.children.length })); return true }
      return false
    }
    return canvasKey(e, true)
  }

  function canvasKey(e: React.KeyboardEvent, readOnly = false): boolean {
    const mod = e.metaKey || e.ctrlKey
    const current = docRef.current
    // Tools, while the canvas has focus (Figma's keys: Shift-L arrow, Shift-P pencil)
    if (!mod && !e.altKey && !readOnly) {
      const tools: Record<string, Tool> = e.shiftKey
        ? { l: 'arrow', p: 'pencil' }
        : { v: 'select', h: 'hand', f: 'frame', r: 'rect', o: 'ellipse', l: 'line', p: 'pen', b: 'brush', t: 'text' }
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
    // Figma's zoom keys: Shift-0 actual size, Shift-1 fit everything, Shift-2 fit the selection.
    // Shifted digits are different characters on every layout, so these go by the physical key.
    if (!mod && e.shiftKey && e.code === 'Digit0') { setViewport(v => zoomAbout(v, center(), 1 / v.zoom)); return true }
    if (!mod && e.shiftKey && e.code === 'Digit1') { fitTo(page.children); return true }
    if (!mod && e.shiftKey && e.code === 'Digit2' && selection.length) { fitTo(selection); return true }

    // A shape tool with Return makes the shape in the middle of the view
    if (readOnly) {
      if (e.key === 'Escape' && selection.length) { select([]); announce(t('draw.canvas.nothingSelected')); return true }
      if (!mod && (e.key === '[' || e.key === ']')) return stepLayers(e.key === ']')
      return false
    }

    if (e.key === 'Enter' && tool !== 'select' && tool !== 'hand' && tool !== 'pen' && tool !== 'pencil' && tool !== 'brush') {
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
    if (!mod && (e.key === '[' || e.key === ']')) return stepLayers(e.key === ']')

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
        // In a grid, left and right step one cell, up and down a whole row
        const step1 = flow.layout.grid ? arrow[0] + arrow[1] * flow.layout.grid.columns.length : flow.layout.direction === 'row' ? arrow[0] : arrow[1]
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

  /** Selects the next layer up (towards the front) or down among the selection's siblings */
  function stepLayers(up: boolean): boolean {
    const current = docRef.current
    const parent = selection.length ? getNode(current, selection[0]!)?.parent ?? pageId : pageId
    const list = getPage(current, parent)?.children ?? (getNode(current, parent) as { children?: string[] } | undefined)?.children ?? []
    if (!list.length) return true
    const i = selection.length ? list.indexOf(selection[0]!) : -1
    const next = list[(i + (up ? 1 : list.length - 1) + (i < 0 && !up ? 1 : 0)) % list.length]!
    select([next])
    announceSelection([next])
    return true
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
  const cursor = spaceHeld || tool === 'hand' ? (g?.kind === 'pan' ? 'grabbing' : 'grab') : tool === 'select' || inspect ? 'default' : 'crosshair'
  const pencilPoints = g?.kind === 'pencil' ? g.points.map(q => toScreen(viewport, q)) : null

  // Redlines: Dev Mode always, Option in design; from the selection to the layer under the pointer
  const redlines = (() => {
    if (!(inspect || altHeld) || g || editing || pointEdit || !hover || !selection.length || selection.includes(hover)) return null
    const ids = topmostOf(doc, selection).filter(id => getNode(doc, id))
    const a = unionBounds(doc, ids)
    if (!a || !getNode(doc, hover)) return null
    const b = worldBounds(doc, hover)
    return { lines: measureBetween(a, b), b }
  })()
  /** The size badge under a single selection, like Figma's "390 × 844" */
  const sizeBadge = (() => {
    if (!selBox || editing || g?.kind === 'pencil') return null
    const ids = selBox.ids
    const b = ids.length === 1 ? getNode(doc, ids[0]!) : unionBounds(doc, ids)
    if (!b) return null
    const bottom = selBox.corners.reduce((m, q) => (q.y > m.y ? q : m), selBox.corners[0]!)
    const cx = selBox.corners.reduce((sum, q) => sum + q.x, 0) / selBox.corners.length
    const r = (n: number) => Math.round(n * 100) / 100
    return { x: cx, y: bottom.y + 10, text: `${r(b.width)} × ${r(b.height)}` }
  })()

  return (
    <div
      ref={root}
      tabIndex={0}
      role="group"
      aria-roledescription={t('draw.canvas.roleDescription')}
      aria-label={doc.name}
      aria-describedby="draw-canvas-help"
      className="relative h-full w-full overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus"
      // No text selection on the canvas: a double-click would select the labels, and dragging a selection starts the
      // browser's own drag, which cancels the pointer mid-gesture
      style={{ background: page.background, cursor, touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', ...overlayVars(page.background) } as React.CSSProperties}
      onDragStart={e => e.preventDefault()}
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
        {selBox && !editing && !pointEdit && tool === 'select' && !inspect && (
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
          if (g?.kind === 'create' && (g.tool === 'line' || g.tool === 'arrow')) {
            const s0 = toScreen(viewport, g.start)
            const s1 = toScreen(viewport, g.current)
            const head = g.tool === 'arrow' ? arrowSubpaths(s0, s1, 12)[1] : undefined
            return (
              <g>
                <line x1={s0.x} y1={s0.y} x2={s1.x} y2={s1.y} stroke="var(--draw-accent)" strokeWidth={1.5} />
                {head && <polyline points={head.points.map(q => `${q.x},${q.y}`).join(' ')} fill="none" stroke="var(--draw-accent)" strokeWidth={1.5} />}
              </g>
            )
          }
          if (g?.kind === 'create' && (g.tool === 'polygon' || g.tool === 'star')) {
            const w = createPreview.width * viewport.zoom
            const h = createPreview.height * viewport.zoom
            const pts = g.tool === 'polygon' ? polygonPoints(w, h, POLYGON_SIDES) : starPoints(w, h, STAR_POINTS)
            return <polygon points={pts.map(q => `${q.x + a.x},${q.y + a.y}`).join(' ')} fill="none" stroke="var(--draw-accent)" strokeWidth={1.5} />
          }
          return <rect x={a.x} y={a.y} width={createPreview.width * viewport.zoom} height={createPreview.height * viewport.zoom} rx={g?.kind === 'create' && g.tool === 'ellipse' ? 9999 : 0} fill="none" stroke="var(--draw-accent)" strokeWidth={1.5} />
        })()}
        {pencilPoints && pencilPoints.length > 1 && (tool === 'brush' ? (() => {
          // The brush as it will look, at the current zoom: run the stroke so far through the same brush geometry
          const net = networkFromSubpaths([{ closed: false, points: pencilPoints.map(q => ({ x: q.x, y: q.y })) }])
          const style = editor.brushStyle
          const b = brushedStroke(net, { paint: { type: 'solid', color: style.color, opacity: 1 }, width: style.width * viewport.zoom, cap: 'round', join: 'round', dash: [], brush: style.brush }, 'preview')
          return b ? <path d={b.d} fill={style.color} fillOpacity={0.85} /> : null
        })() : (
          <polyline points={pencilPoints.map(q => `${q.x},${q.y}`).join(' ')} fill="none" stroke="var(--draw-accent)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        ))}
        {sizeBadge && !redlines && (
          <g>
            <rect x={sizeBadge.x - (sizeBadge.text.length * 3.4 + 6)} y={sizeBadge.y} width={sizeBadge.text.length * 6.8 + 12} height={18} rx={3} fill="var(--draw-accent)" />
            <text x={sizeBadge.x} y={sizeBadge.y + 12.5} fontSize={11} textAnchor="middle" fill="var(--draw-handle-fill)" className="font-mono tabular-nums">{sizeBadge.text}</text>
          </g>
        )}
        {redlines && (
          <g>
            {(() => { const c = worldCorners(doc, hover!).map(q => toScreen(viewport, q)); return <polygon points={c.map(q => `${q.x},${q.y}`).join(' ')} fill="none" stroke="var(--draw-guide)" strokeWidth={1} strokeDasharray="3 2" /> })()}
            {redlines.lines.map((m, i) => {
              const a = toScreen(viewport, { x: m.x1, y: m.y1 })
              const b = toScreen(viewport, { x: m.x2, y: m.y2 })
              const label = String(m.length)
              const mx = (a.x + b.x) / 2
              const my = (a.y + b.y) / 2
              const w = label.length * 6.8 + 10
              return (
                <g key={i}>
                  <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--draw-guide)" strokeWidth={1} />
                  <rect x={mx - w / 2} y={my - 9} width={w} height={18} rx={3} fill="var(--draw-guide)" />
                  <text x={mx} y={my + 4} fontSize={11} textAnchor="middle" fill="var(--draw-guide-text)" className="font-mono tabular-nums">{label}</text>
                </g>
              )
            })}
          </g>
        )}
        {penNode && pen && pen.from !== null && pointer && (() => {
          // The next line, from the last point to the pointer, curving out along a pulled handle
          const m = worldMatrix(doc, penNode.id)
          const v = penNode.vertices[pen.from]
          if (!v) return null
          const a = toScreen(viewport, applyMatrix(m, v))
          const b = toScreen(viewport, pointer)
          const c = pen.out ? toScreen(viewport, applyMatrix(m, { x: v.x + pen.out.x, y: v.y + pen.out.y })) : a
          return (
            <g>
              <path d={`M${a.x} ${a.y}C${c.x} ${c.y} ${b.x} ${b.y} ${b.x} ${b.y}`} fill="none" stroke="var(--draw-accent)" strokeWidth={1} strokeDasharray="4 3" />
              {pen.out && <line x1={a.x} y1={a.y} x2={c.x} y2={c.y} stroke="var(--draw-accent)" strokeWidth={1} />}
              {pen.out && <circle cx={c.x} cy={c.y} r={3.5} fill="var(--draw-handle-fill)" stroke="var(--draw-accent)" strokeWidth={1.5} />}
            </g>
          )
        })()}
        {pathNode && bucket && (() => {
          // Filling areas: every closed area outlined, filled ones tinted, the picked or pointed-at one marked
          const m = worldMatrix(doc, pathNode.id)
          const hovered = bucket.face !== null ? bucketFaces[bucket.face] : pointer ? faceAt(pathNode, toLocal(pathNode.id, pointer, doc)) : undefined
          return bucketFaces.map((f, i) => {
            const pts = f.ring.map(q => toScreen(viewport, applyMatrix(m, q))).map(q => `${q.x},${q.y}`).join(' ')
            const filled = areaShows(pathNode, f)
            const active = !!hovered && sameLoop(hovered.loop, f.loop)
            return (
              <polygon key={i} points={pts} fill={active || filled ? 'var(--draw-accent-tint)' : 'none'}
                stroke="var(--draw-accent)" strokeWidth={active ? 2.5 : 1} strokeDasharray={active ? undefined : '4 3'} />
            )
          })
        })()}
        {(pathNode ?? penNode) && (() => {
          const node = (pathNode ?? penNode)!
          const sp = screenPoints(node, worldMatrix(doc, node.id), viewport)
          const picked = pointSel?.id === node.id ? pointSel.vertices : []
          return (
            <g>
              {sp.handles.map(h => (
                <g key={`h${h.edge}${h.end}`}>
                  <line x1={h.anchor.x} y1={h.anchor.y} x2={h.at.x} y2={h.at.y} stroke="var(--draw-accent)" strokeWidth={1} />
                  <circle cx={h.at.x} cy={h.at.y} r={3.5} fill="var(--draw-handle-fill)" stroke="var(--draw-accent)" strokeWidth={1.5} />
                </g>
              ))}
              {sp.vertices.map((v, i) => {
                const active = picked.includes(i) || pen?.from === i
                // A junction of three or more lines draws as a square, so it reads apart from a plain point without colour
                const junction = linesAt(node, i) > 2
                return junction
                  ? <rect key={i} x={v.x - 4.5} y={v.y - 4.5} width={9} height={9} fill={active ? 'var(--draw-accent)' : 'var(--draw-handle-fill)'} stroke="var(--draw-accent)" strokeWidth={1.5} />
                  : <rect key={i} x={v.x - 4} y={v.y - 4} width={8} height={8} transform={`rotate(45 ${v.x} ${v.y})`} fill={active ? 'var(--draw-accent)' : 'var(--draw-handle-fill)'} stroke="var(--draw-accent)" strokeWidth={1.5} />
              })}
            </g>
          )
        })()}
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
        textTransform: node.textCase && node.textCase !== 'small-caps' ? TEXT_TRANSFORM[node.textCase] : undefined,
        fontVariantCaps: node.textCase === 'small-caps' ? 'small-caps' : undefined,
        textDecoration: textDecorationValue(node),
        // Middle and bottom lines in a fixed box: the textarea pads down to where they're drawn
        paddingTop: textOffsetY(node, layoutText(node).lines.length * node.fontSize * node.lineHeight) * viewport.zoom || undefined,
        boxSizing: 'border-box',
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
    // Redline labels sit on the guide colour: dark text on the light pink, white on the deep one (4.5:1 both ways)
    '--draw-guide-text': dark ? '#1f1e1b' : '#ffffff',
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

export interface CanvasZoom {
  fitAll: () => void
  fitSelection: () => void
  zoomBy: (factor: number) => void
  actualSize: () => void
}
