/**
 * The canvas: frames laid out side by side in one pannable, zoomable world, and an overlay that
 * draws hover and selection in screen space so lines stay one pixel at any zoom.
 *
 * Hover and selection never wait on a frame: the overlay hit-tests the boxes each frame last
 * reported (packages/workbench/src/canvas/geometry.ts) and draws at once.
 *
 * Keyboard: the canvas is one focusable region. Up and Down move between siblings, Return goes
 * into the first child, Escape goes to the parent, + and − zoom, 0 fits everything in view. Tab
 * always leaves, so the canvas never traps focus. Every selection is announced in words.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import {
  hitTest, indexBoxes, toCanvas, toScreen, zoomAt, clampZoom, siblingOf, describeLayer, layerName,
  type CanvasFrame as FrameData, type HostToFrame, type Layer, type NodeBox, type Viewport,
} from '@craft-agent/workbench/canvas'
import { cn } from '@/lib/utils'
import { CanvasFrame, type CanvasFrameHandle, type FrameLayout } from './CanvasFrame'

const GAP = 96
const LABEL_H = 28
const MIN_FRAME_H = 120
const PAD = 48

interface Props {
  frames: FrameData[]
  css: string
  width: number
  layers: Map<string, Layer>
  selectedId: string | null
  onSelect: (id: string | null) => void
  /** Called with a function that sends a message to the frame holding a node */
  onReady?: (send: (nodeId: string, message: HostToFrame) => void) => void
}

interface Placed {
  frame: FrameData
  x: number
  y: number
}

/** The frame a node lives in: its id's first segment is the frame's root id */
export function rootOf(nodeId: string): string {
  return nodeId.split('.')[0]!
}

export function Canvas({ frames, css, width, layers, selectedId, onSelect, onReady }: Props) {
  const { t } = useTranslation()
  const container = React.useRef<HTMLDivElement>(null)
  const handles = React.useRef(new Map<string, CanvasFrameHandle>())
  const [layouts, setLayouts] = React.useState<Map<string, FrameLayout>>(new Map())
  const [viewport, setViewport] = React.useState<Viewport>({ zoom: 1, panX: PAD, panY: PAD })
  const [hoverId, setHoverId] = React.useState<string | null>(null)
  const [announcement, setAnnouncement] = React.useState('')
  const fitted = React.useRef(false)
  const drag = React.useRef<{ x: number; y: number; panX: number; panY: number; moved: boolean } | null>(null)

  const placed: Placed[] = React.useMemo(
    () => frames.map((frame, i) => ({ frame, x: i * (width + GAP), y: LABEL_H })),
    [frames, width],
  )

  const onLayout = React.useCallback((rootId: string, layout: FrameLayout) => {
    setLayouts(prev => new Map(prev).set(rootId, layout))
  }, [])

  // Messages to a node go to the frame that holds it
  React.useEffect(() => {
    onReady?.((nodeId, message) => handles.current.get(rootOf(nodeId))?.send(message))
  }, [onReady])

  const frameHeight = (rootId: string) => Math.max(MIN_FRAME_H, Math.ceil(layouts.get(rootId)?.height ?? MIN_FRAME_H))

  const fit = React.useCallback(() => {
    const el = container.current
    if (!el || placed.length === 0) return
    const worldW = placed.length * width + (placed.length - 1) * GAP
    const worldH = LABEL_H + Math.max(...placed.map(p => frameHeight(p.frame.rootId)))
    const zoom = clampZoom(Math.min(1, (el.clientWidth - PAD * 2) / worldW, (el.clientHeight - PAD * 2) / worldH))
    setViewport({ zoom, panX: Math.max(PAD, (el.clientWidth - worldW * zoom) / 2), panY: PAD })
  }, [placed, width, layouts])

  // Fit once the first frame has reported, and again when the breakpoint width changes
  React.useEffect(() => { fitted.current = false }, [width, frames])
  React.useEffect(() => {
    if (!fitted.current && placed.length > 0 && placed.every(p => layouts.has(p.frame.rootId))) {
      fitted.current = true
      fit()
    }
  }, [layouts, placed, fit])

  /** Boxes in world coordinates, by node id */
  const world = React.useMemo(() => {
    const out = new Map<string, NodeBox>()
    for (const p of placed) {
      for (const b of layouts.get(p.frame.rootId)?.nodes ?? []) out.set(b.id, { ...b, x: b.x + p.x, y: b.y + p.y })
    }
    return out
  }, [placed, layouts])

  function pointAt(e: { clientX: number; clientY: number }) {
    const rect = container.current!.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }

  function nodeAt(screen: { x: number; y: number }): string | null {
    const p = toCanvas(screen, viewport)
    const frame = placed.find(f => p.x >= f.x && p.x <= f.x + width && p.y >= f.y && p.y <= f.y + frameHeight(f.frame.rootId))
    if (!frame) return null
    const boxes = layouts.get(frame.frame.rootId)?.nodes ?? []
    return hitTest(boxes, { x: p.x - frame.x, y: p.y - frame.y })?.id ?? null
  }

  const announce = React.useCallback((id: string | null) => {
    setAnnouncement(id ? describeLayer(layers, id) : t('workbench.canvas.nothingSelected'))
  }, [layers, t])

  const select = React.useCallback((id: string | null) => {
    onSelect(id)
    announce(id)
  }, [onSelect, announce])

  function onPointerDown(e: React.PointerEvent) {
    if (e.button !== 0 && e.button !== 1) return
    container.current?.focus({ preventScroll: true })
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, panX: viewport.panX, panY: viewport.panY, moved: false }
  }

  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current
    if (d) {
      const dx = e.clientX - d.x
      const dy = e.clientY - d.y
      if (d.moved || Math.abs(dx) + Math.abs(dy) > 3) {
        d.moved = true
        setViewport(v => ({ ...v, panX: d.panX + dx, panY: d.panY + dy }))
        return
      }
    }
    setHoverId(nodeAt(pointAt(e)))
  }

  function onPointerUp(e: React.PointerEvent) {
    const d = drag.current
    drag.current = null
    if (d && !d.moved && e.button === 0) select(nodeAt(pointAt(e)))
  }

  // Wheel pans; pinch (which Chromium reports as ctrl + wheel) or ⌘ + wheel zooms about the pointer
  React.useEffect(() => {
    const el = container.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const at = { x: e.clientX - rect.left, y: e.clientY - rect.top }
      if (e.ctrlKey || e.metaKey) setViewport(v => zoomAt(v, at, v.zoom * Math.exp(-e.deltaY * 0.01)))
      else setViewport(v => ({ ...v, panX: v.panX - e.deltaX, panY: v.panY - e.deltaY }))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  function zoomBy(factor: number) {
    const el = container.current
    if (!el) return
    setViewport(v => zoomAt(v, { x: el.clientWidth / 2, y: el.clientHeight / 2 }, v.zoom * factor))
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const first = placed[0]?.frame.rootId ?? null
    const current = selectedId && layers.has(selectedId) ? selectedId : null
    let next: string | null | undefined
    switch (e.key) {
      case 'ArrowDown': next = current ? siblingOf(layers, current, 1) ?? current : first; break
      case 'ArrowUp': next = current ? siblingOf(layers, current, -1) ?? current : first; break
      case 'Enter': next = current ? layers.get(current)?.childIds[0] ?? current : first; break
      case 'Escape': next = current ? layers.get(current)?.parentId ?? null : null; break
      case '+': case '=': zoomBy(1.25); e.preventDefault(); return
      case '-': zoomBy(0.8); e.preventDefault(); return
      case '0': fit(); e.preventDefault(); return
      default: return
    }
    e.preventDefault()
    select(next ?? null)
  }

  const box = (id: string | null) => {
    const b = id ? world.get(id) : undefined
    if (!b) return null
    const tl = toScreen({ x: b.x, y: b.y }, viewport)
    return { left: tl.x, top: tl.y, width: b.w * viewport.zoom, height: b.h * viewport.zoom }
  }
  const selectedBox = box(selectedId)
  const hoverBox = hoverId && hoverId !== selectedId ? box(hoverId) : null
  const selectedLayer = selectedId ? layers.get(selectedId) : undefined

  return (
    <div className="relative h-full min-h-0 w-full overflow-hidden bg-foreground-2">
      <div
        ref={container}
        tabIndex={0}
        role="group"
        aria-roledescription={t('workbench.canvas.roleDescription')}
        aria-label={t('workbench.canvas.label')}
        aria-describedby="wb-canvas-help"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => setHoverId(null)}
        onKeyDown={onKeyDown}
        className="absolute inset-0 cursor-default outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus"
      >
        <div
          className="absolute left-0 top-0 origin-top-left"
          style={{ transform: `translate(${viewport.panX}px, ${viewport.panY}px) scale(${viewport.zoom})` }}
        >
          {placed.map(p => (
            <div key={p.frame.rootId} className="absolute" style={{ left: p.x, top: 0, width }}>
              <div className="flex items-end truncate text-label-sm text-secondary" style={{ height: LABEL_H, paddingBottom: 6 }} aria-hidden="true">
                {p.frame.name}
              </div>
              <div className="shadow-elev-1">
                <CanvasFrame
                  ref={h => { if (h) handles.current.set(p.frame.rootId, h); else handles.current.delete(p.frame.rootId) }}
                  rootId={p.frame.rootId}
                  body={p.frame.body}
                  css={css}
                  width={width}
                  minHeight={MIN_FRAME_H}
                  onLayout={onLayout}
                />
              </div>
            </div>
          ))}
        </div>

        {/* Overlay, in screen space */}
        {hoverBox && (
          <div aria-hidden="true" className="pointer-events-none absolute border border-accent" style={hoverBox} />
        )}
        {selectedBox && (
          <div aria-hidden="true" className="pointer-events-none absolute outline outline-2 outline-accent" style={selectedBox}>
            <span className="absolute -top-6 left-0 whitespace-nowrap rounded-sm bg-accent-solid px-1.5 py-0.5 text-label-sm text-on-accent">
              {selectedLayer ? layerName(selectedLayer.node) : ''}
            </span>
            {(['-left-1 -top-1', '-right-1 -top-1', '-left-1 -bottom-1', '-right-1 -bottom-1'] as const).map(pos => (
              <span key={pos} className={cn('absolute size-2 border border-accent bg-background', pos)} />
            ))}
          </div>
        )}
      </div>

      {/* Zoom controls: real buttons with names, the keys in their tooltips in words */}
      <div className="glass-control absolute bottom-3 right-3 flex items-center gap-0.5 rounded-lg bg-raised p-0.5 shadow-elev-1">
        <button type="button" onClick={() => zoomBy(0.8)} title={t('workbench.canvas.zoomOutKey')} aria-label={t('workbench.canvas.zoomOut')} className="inline-flex size-control items-center justify-center rounded-md text-label state-overlay">−</button>
        <button type="button" onClick={fit} title={t('workbench.canvas.fitKey')} className="inline-flex h-control items-center rounded-md px-2 text-label tabular-nums state-overlay">
          <span className="sr-only">{t('workbench.canvas.fit')}, </span>{Math.round(viewport.zoom * 100)}%
        </button>
        <button type="button" onClick={() => zoomBy(1.25)} title={t('workbench.canvas.zoomInKey')} aria-label={t('workbench.canvas.zoomIn')} className="inline-flex size-control items-center justify-center rounded-md text-label state-overlay">+</button>
      </div>

      <p id="wb-canvas-help" className="sr-only">{t('workbench.canvas.help')}</p>
      <p role="status" aria-live="polite" className="sr-only">{announcement}</p>
    </div>
  )
}
