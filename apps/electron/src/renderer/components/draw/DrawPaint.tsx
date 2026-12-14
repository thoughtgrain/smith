/**
 * One fill, edited: its kind (solid, linear, radial, angular, diamond, mesh, pattern, image) and everything about it as labelled
 * fields, so a gradient can be made exactly by keyboard. "Edit on canvas" shows its handles on the
 * canvas for dragging: a linear gradient's two ends, a radial one's center and radii, a mesh's points.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import {
  BLEND_MODES, IMAGE_FILL_MODES, PATTERNS, imagePlacement, linearAngle, linearAtAngle, makeMesh, meshPoint, patternTileMarkup, representativeColor, sortedStops,
  type BlendMode, type GradientStop, type Hex, type ImagePaint, type MeshPaint, type Paint, type PatternPaint,
} from '@craft-agent/draw'
import { Button } from '@/components/ui/button'
import { ColorField, NumberField } from './DrawInspector'

const SELECT = 'h-control min-w-0 rounded-md border border-control bg-background px-2 text-label-sm outline-none focus-visible:ring-2 focus-visible:ring-focus'

/** Lighter or darker by a share, for a second stop or corner that reads as a gradient straight away */
function shade(hex: Hex, by: number): Hex {
  const v = parseInt(hex.slice(1), 16)
  const ch = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map(c => Math.round(by > 0 ? c + (255 - c) * by : c * (1 + by)))
  return `#${ch.map(c => c.toString(16).padStart(2, '0')).join('')}`
}

/** The same paint as another kind, keeping its colors as far as they carry over */
export function convertPaint(p: Paint, kind: Paint['type']): Paint {
  if (p.type === kind) return p
  const base = representativeColor(p)
  const stops: GradientStop[] = p.type === 'linear' || p.type === 'radial' || p.type === 'angular' || p.type === 'diamond'
    ? p.stops
    : [{ offset: 0, color: base, opacity: 1 }, { offset: 1, color: shade(base, -0.45), opacity: 1 }]
  const blend = p.blendMode ? { blendMode: p.blendMode } : {}
  return { ...convertBody(p, kind, base, stops), ...blend }
}

function convertBody(p: Paint, kind: Paint['type'], base: Hex, stops: GradientStop[]): Paint {
  switch (kind) {
    case 'solid': return { type: 'solid', color: base, opacity: p.opacity }
    case 'linear': return { type: 'linear', ...linearAtAngle(180), stops, opacity: p.opacity }
    case 'radial': return { type: 'radial', center: { x: 0.5, y: 0.5 }, radius: { x: 0.5, y: 0.5 }, stops, opacity: p.opacity }
    case 'mesh': {
      const m = makeMesh(3, 3, [base, shade(base, 0.5), shade(base, -0.5), shade(base, -0.2)])
      return { ...m, opacity: p.opacity }
    }
    case 'pattern':
      return { type: 'pattern', pattern: 'dots', color: base, background: shade(base, 0.85), scale: 16, angle: 0, opacity: p.opacity }
    case 'angular': return { type: 'angular', center: { x: 0.5, y: 0.5 }, angle: 0, stops, opacity: p.opacity }
    case 'diamond': return { type: 'diamond', center: { x: 0.5, y: 0.5 }, radius: { x: 0.5, y: 0.5 }, stops, opacity: p.opacity }
    // An image needs a file; PaintField asks for one before it converts (this keeps the paint as it was)
    case 'image': return p
  }
}

/** A mesh with a new grid, keeping its corner colors */
function regrid(m: MeshPaint, size: number): MeshPaint {
  const corners: [Hex, Hex, Hex, Hex] = [
    meshPoint(m, 0, 0).color, meshPoint(m, 0, m.cols - 1).color, meshPoint(m, m.rows - 1, m.cols - 1).color, meshPoint(m, m.rows - 1, 0).color,
  ]
  return { ...makeMesh(size, size, corners), opacity: m.opacity }
}

interface Props {
  label: string
  paint: Paint
  onChange: (p: Paint, merge?: string) => void
  /** Kinds this layer takes (text takes no mesh) */
  kinds?: readonly Paint['type'][]
  width: number
  height: number
  editing: boolean
  onEditOnCanvas: (on: boolean) => void
  /** Layers a pattern fill can use as its tile */
  tileLayers?: { id: string; name: string; width: number }[]
  /** Asks for an image file and stores it with the drawing; null when the person cancels */
  pickImage?: () => Promise<{ asset: string; aspect: number } | null>
  /** Whether this fill can have its own blend mode (text draws one fill, so it doesn't) */
  blend?: boolean
}

export const ALL_FILL_KINDS: readonly Paint['type'][] = ['solid', 'linear', 'radial', 'angular', 'diamond', 'mesh', 'pattern', 'image']

export function PaintField({ label, paint, onChange, kinds = ALL_FILL_KINDS, width, height, editing, onEditOnCanvas, tileLayers = [], pickImage, blend = true }: Props) {
  const { t } = useTranslation()
  const kindId = React.useId()
  const pct = (n: number) => Math.round(n * 1000) / 10
  const shownKinds = kinds.filter(k => k !== 'image' || pickImage || paint.type === 'image')

  const changeKind = async (kind: Paint['type']) => {
    if (kind !== 'image') return onChange(convertPaint(paint, kind))
    const picked = await pickImage?.()
    if (!picked) return
    onChange({ type: 'image', asset: picked.asset, mode: 'fill', aspect: picked.aspect, opacity: paint.opacity, ...(paint.blendMode ? { blendMode: paint.blendMode } : {}) })
  }
  const canvasHandles = paint.type !== 'solid' && paint.type !== 'pattern' && (paint.type !== 'image' || paint.mode === 'crop')

  const kindSelect = (
    <div className="flex flex-col items-stretch gap-1.5">
      <label htmlFor={kindId} className="sr-only">{t('draw.paint.kindOf', { name: label })}</label>
      <select id={kindId} className={SELECT} value={paint.type} onChange={e => void changeKind(e.target.value as Paint['type'])}>
        {shownKinds.map(k => <option key={k} value={k}>{t(`draw.paint.kind.${k}`)}</option>)}
      </select>
      {blend && <FillBlend label={label} paint={paint} onChange={onChange} />}
      {canvasHandles && (
        <Button type="button" size="sm" variant={editing ? 'secondary' : 'ghost'} aria-pressed={editing} onClick={() => onEditOnCanvas(!editing)} className="self-start">
          <Glyph name="pointer" className="size-3.5" /> {t('draw.paint.editOnCanvas')}
        </Button>
      )}
    </div>
  )

  if (paint.type === 'solid') {
    return (
      <div className="flex flex-col gap-1.5">
        {kindSelect}
        <ColorField label={label} paint={paint} onChange={onChange} />
      </div>
    )
  }

  if (paint.type === 'pattern') return <PatternFields label={label} paint={paint} onChange={onChange} kindSelect={kindSelect} tileLayers={tileLayers} />
  if (paint.type === 'image') return <ImageFields label={label} paint={paint} onChange={onChange} kindSelect={kindSelect} width={width} height={height} pickImage={pickImage} />

  if (paint.type === 'mesh') {
    const m = paint
    const setPoint = (i: number, patch: Partial<MeshPaint['points'][number]>, merge?: string) =>
      onChange({ ...m, points: m.points.map((pt, j) => (j === i ? { ...pt, ...patch } : pt)) }, merge)
    return (
      <div className="flex flex-col gap-1.5">
        {kindSelect}
        <div className="grid grid-cols-[88px_1fr] items-center gap-2">
          <label htmlFor={`${kindId}-grid`} className="text-label text-secondary">{t('draw.paint.grid')}</label>
          <select id={`${kindId}-grid`} className={SELECT} value={m.rows} onChange={e => onChange(regrid(m, Number(e.target.value)))}>
            {[2, 3, 4, 5].map(n => <option key={n} value={n}>{`${n} × ${n}`}</option>)}
          </select>
        </div>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1 text-label text-secondary">{t('draw.paint.points')}</legend>
          {m.points.map((pt, i) => {
            const name = t('draw.paint.pointName', { row: Math.floor(i / m.cols) + 1, col: (i % m.cols) + 1 })
            return (
              <div key={i} className="flex flex-col gap-1 rounded-md bg-fill-hover/40 p-1.5">
                <ColorField label={name} paint={{ type: 'solid', color: pt.color, opacity: pt.opacity }} onChange={(c, merge) => setPoint(i, { color: c.color, opacity: c.opacity }, merge)} />
                <div className="grid grid-cols-2 gap-1">
                  <NumberField label={t('draw.paint.pointX', { name })} short="X" suffix="%" value={pct(pt.x)} onCommit={(v, merge) => setPoint(i, { x: v / 100 }, merge)} />
                  <NumberField label={t('draw.paint.pointY', { name })} short="Y" suffix="%" value={pct(pt.y)} onCommit={(v, merge) => setPoint(i, { y: v / 100 }, merge)} />
                </div>
              </div>
            )
          })}
        </fieldset>
        <OpacityRow label={label} value={paint.opacity} onChange={(v, merge) => onChange({ ...paint, opacity: v }, merge)} />
      </div>
    )
  }

  // Linear, radial, angular and diamond
  const g = paint
  const stops = sortedStops(g.stops)
  const setStops = (next: GradientStop[], merge?: string) => onChange({ ...g, stops: next }, merge)
  return (
    <div className="flex flex-col gap-1.5">
      {kindSelect}
      {g.type === 'linear' ? (
        <div className="grid grid-cols-[88px_1fr] items-center gap-2">
          <span className="text-label text-secondary">{t('draw.paint.angle')}</span>
          <NumberField label={t('draw.paint.angleOf', { name: label })} suffix="°" min={-360} max={360} value={linearAngle(g, width, height)}
            onCommit={(v, merge) => onChange({ ...g, ...linearAtAngle(v) }, merge)} />
        </div>
      ) : g.type === 'angular' ? (
        <>
          <div className="grid grid-cols-2 gap-1">
            <NumberField label={t('draw.paint.centerX', { name: label })} short="X" suffix="%" value={pct(g.center.x)} onCommit={(v, merge) => onChange({ ...g, center: { ...g.center, x: v / 100 } }, merge)} />
            <NumberField label={t('draw.paint.centerY', { name: label })} short="Y" suffix="%" value={pct(g.center.y)} onCommit={(v, merge) => onChange({ ...g, center: { ...g.center, y: v / 100 } }, merge)} />
          </div>
          <div className="grid grid-cols-[88px_1fr] items-center gap-2">
            <span className="text-label text-secondary">{t('draw.paint.startAngle')}</span>
            <NumberField label={t('draw.paint.startAngleOf', { name: label })} suffix="°" min={-360} max={360} value={g.angle}
              onCommit={(v, merge) => onChange({ ...g, angle: v }, merge)} />
          </div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-1">
            <NumberField label={t('draw.paint.centerX', { name: label })} short="X" suffix="%" value={pct(g.center.x)} onCommit={(v, merge) => onChange({ ...g, center: { ...g.center, x: v / 100 } }, merge)} />
            <NumberField label={t('draw.paint.centerY', { name: label })} short="Y" suffix="%" value={pct(g.center.y)} onCommit={(v, merge) => onChange({ ...g, center: { ...g.center, y: v / 100 } }, merge)} />
          </div>
          <div className="grid grid-cols-2 gap-1">
            <NumberField label={t('draw.paint.radiusX', { name: label })} short="W" suffix="%" min={1} value={pct(g.radius.x)} onCommit={(v, merge) => onChange({ ...g, radius: { ...g.radius, x: Math.max(0.01, v / 100) } }, merge)} />
            <NumberField label={t('draw.paint.radiusY', { name: label })} short="H" suffix="%" min={1} value={pct(g.radius.y)} onCommit={(v, merge) => onChange({ ...g, radius: { ...g.radius, y: Math.max(0.01, v / 100) } }, merge)} />
          </div>
        </>
      )}
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1 flex w-full items-center justify-between text-label text-secondary">
          {t('draw.paint.stops')}
        </legend>
        {stops.map((st, i) => {
          const name = t('draw.paint.stopName', { n: i + 1 })
          return (
            <div key={i} className="flex items-start gap-1">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <ColorField label={name} paint={{ type: 'solid', color: st.color, opacity: st.opacity }}
                  onChange={(c, merge) => setStops(stops.map((x, j) => (j === i ? { ...x, color: c.color, opacity: c.opacity } : x)), merge)} />
                <NumberField label={t('draw.paint.stopPosition', { name })} short="@" suffix="%" min={0} max={100} value={pct(st.offset)}
                  onCommit={(v, merge) => setStops(stops.map((x, j) => (j === i ? { ...x, offset: v / 100 } : x)), merge)} />
              </div>
              {stops.length > 2 && (
                <Button type="button" size="sm" variant="ghost" className="size-6 shrink-0 p-0" aria-label={t('draw.inspector.removeNamed', { name })} title={t('draw.inspector.remove')}
                  onClick={() => setStops(stops.filter((_, j) => j !== i))}>
                  <Glyph name="minus" className="size-3.5" />
                </Button>
              )}
            </div>
          )
        })}
        <Button type="button" size="sm" variant="ghost" className="self-start" onClick={() => {
          // A new stop halfway along the widest gap, in the color between its neighbours
          let at = 0
          for (let i = 1; i < stops.length; i++) if (stops[i]!.offset - stops[i - 1]!.offset > stops[at + 1]!.offset - stops[at]!.offset) at = i - 1
          const a = stops[at]!
          const b = stops[at + 1]!
          const mixHex = (x: string, y: string) => `#${[1, 3, 5].map(k => Math.round((parseInt(x.slice(k, k + 2), 16) + parseInt(y.slice(k, k + 2), 16)) / 2).toString(16).padStart(2, '0')).join('')}`
          setStops([...stops, { offset: (a.offset + b.offset) / 2, color: mixHex(a.color, b.color), opacity: (a.opacity + b.opacity) / 2 }])
        }}>
          <Glyph name="plus" className="size-3.5" /> {t('draw.paint.addStop')}
        </Button>
      </fieldset>
      <OpacityRow label={label} value={g.opacity} onChange={(v, merge) => onChange({ ...g, opacity: v }, merge)} />
    </div>
  )
}

/**
 * A pattern fill: the tile as a picker of small previews (radio buttons, each named), its colour
 * and background, tile size and angle.
 */
function PatternFields({ label, paint, onChange, kindSelect, tileLayers }: { label: string; paint: PatternPaint; onChange: (p: Paint, merge?: string) => void; kindSelect: React.ReactNode; tileLayers: { id: string; name: string; width: number }[] }) {
  const { t } = useTranslation()
  const tileId = React.useId()
  const missing = !!paint.source && !tileLayers.some(l => l.id === paint.source)
  // Preview tiles need ids unique on the page (several fields can show at once); useId's colons don't work in url(#…)
  const uid = React.useId().replace(/[^a-zA-Z0-9_-]/g, '')
  return (
    <div className="flex flex-col gap-1.5">
      {kindSelect}
      <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-2">
        <label htmlFor={tileId} className="text-label text-secondary">{t('draw.paint.tile')}</label>
        <select id={tileId} className={`${SELECT} w-full`} value={paint.source ?? ''}
          onChange={e => {
            const source = e.target.value || undefined
            // A layer tile starts at the layer's own width, so it repeats at the size it was drawn
            const layer = tileLayers.find(l => l.id === source)
            onChange({ ...paint, source, ...(layer ? { scale: Math.max(2, Math.round(layer.width)) } : {}) })
          }}>
          <option value="">{t('draw.paint.tileBuiltIn')}</option>
          {missing && <option value={paint.source}>{t('draw.paint.tileMissing')}</option>}
          {tileLayers.length > 0 && (
            <optgroup label={t('draw.paint.tileLayers')}>
              {tileLayers.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
            </optgroup>
          )}
        </select>
      </div>
      {missing && <p role="status" className="text-caption text-secondary">{t('draw.paint.tileMissingHint')}</p>}
      {paint.source && !missing && <p className="text-caption text-tertiary">{t('draw.paint.tileHint')}</p>}
      <div role="radiogroup" aria-label={t('draw.paint.patternOf', { name: label })} hidden={!!paint.source && !missing} className="grid grid-cols-4 gap-1">
        {PATTERNS.map(k => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={paint.pattern === k}
            aria-label={t(`draw.pattern.${k}`)}
            title={t(`draw.pattern.${k}`)}
            onClick={() => onChange({ ...paint, pattern: k })}
            className={`flex h-9 items-center justify-center rounded-md border outline-none focus-visible:ring-2 focus-visible:ring-focus ${paint.pattern === k ? 'border-focus ring-1 ring-focus' : 'border-subtle hover:bg-fill-hover'}`}
          >
            <svg aria-hidden="true" viewBox="0 0 2 2" className="size-6 rounded-sm" style={{ background: paint.background ?? 'transparent' }}>
              <defs dangerouslySetInnerHTML={{ __html: `<pattern id="pp${uid}-${k}" patternUnits="userSpaceOnUse" width="1" height="1">${patternTileMarkup({ pattern: k, color: paint.color })}</pattern>` }} />
              <rect width="2" height="2" fill={`url(#pp${uid}-${k})`} />
            </svg>
          </button>
        ))}
      </div>
      {/* A layer tile brings its own colours, so the tile colour only matters for the built-in tiles */}
      {(!paint.source || missing) && (
        <ColorField label={t('draw.paint.patternColorOf', { name: label })} paint={{ type: 'solid', color: paint.color, opacity: paint.opacity }}
          onChange={(c, merge) => onChange({ ...paint, color: c.color, opacity: c.opacity }, merge)} />
      )}
      {paint.background ? (
        <div className="flex items-center gap-1">
          <div className="min-w-0 flex-1">
            <ColorField label={t('draw.paint.patternBackgroundOf', { name: label })} paint={{ type: 'solid', color: paint.background, opacity: 1 }}
              onChange={(c, merge) => onChange({ ...paint, background: c.color }, merge)} />
          </div>
          <Button type="button" size="sm" variant="ghost" className="size-6 shrink-0 p-0" aria-label={t('draw.paint.patternNoBackground')} title={t('draw.paint.patternNoBackground')}
            onClick={() => onChange({ ...paint, background: null })}>
            <Glyph name="minus" className="size-3.5" />
          </Button>
        </div>
      ) : (
        <Button type="button" size="sm" variant="ghost" className="self-start" onClick={() => onChange({ ...paint, background: '#ffffff' })}>
          <Glyph name="plus" className="size-3.5" /> {t('draw.paint.patternAddBackground')}
        </Button>
      )}
      <div className="grid grid-cols-2 gap-1">
        <NumberField label={t('draw.paint.patternScaleOf', { name: label })} short={t('draw.inspector.sizeShort')} min={2} max={2000} value={paint.scale}
          onCommit={(v, merge) => onChange({ ...paint, scale: v }, merge)} />
        <NumberField label={t('draw.paint.angleOf', { name: label })} suffix="°" min={-360} max={360} value={paint.angle}
          onCommit={(v, merge) => onChange({ ...paint, angle: v }, merge)} />
      </div>
    </div>
  )
}

function OpacityRow({ label, value, onChange }: { label: string; value: number; onChange: (v: number, merge?: string) => void }) {
  const { t } = useTranslation()
  return (
    <div className="grid grid-cols-[88px_1fr] items-center gap-2">
      <span className="text-label text-secondary">{t('draw.inspector.opacity')}</span>
      <NumberField label={t('draw.inspector.opacityOf', { name: label })} min={0} max={100} suffix="%" value={Math.round(value * 100)} onCommit={(v, merge) => onChange(v / 100, merge)} />
    </div>
  )
}

/** A fill's own blend mode, mixing it with the fills under it (Figma's per-fill blend) */
function FillBlend({ label, paint, onChange }: { label: string; paint: Paint; onChange: (p: Paint, merge?: string) => void }) {
  const { t } = useTranslation()
  return (
    <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-2">
      <span className="text-label text-secondary">{t('draw.paint.blend')}</span>
      <select aria-label={t('draw.paint.blendOf', { name: label })} className={SELECT} value={paint.blendMode ?? 'normal'}
        onChange={e => {
          const mode = e.target.value as BlendMode
          const { blendMode: _drop, ...rest } = paint
          onChange(mode === 'normal' ? (rest as Paint) : { ...paint, blendMode: mode })
        }}>
        {BLEND_MODES.map(m => <option key={m} value={m}>{t(`draw.blend.${m}`)}</option>)}
      </select>
    </div>
  )
}

/**
 * An image fill: how it sits in the box (fill, fit, crop, tile), the crop's position and size or the
 * tile's width, and a button to choose another file. The crop can also be dragged on the canvas.
 */
function ImageFields({ label, paint, onChange, kindSelect, width, height, pickImage }: {
  label: string; paint: ImagePaint; onChange: (p: Paint, merge?: string) => void; kindSelect: React.ReactNode
  width: number; height: number; pickImage?: () => Promise<{ asset: string; aspect: number } | null>
}) {
  const { t } = useTranslation()
  const modeId = React.useId()
  const pct = (n: number) => Math.round(n * 1000) / 10
  const setMode = (mode: ImagePaint['mode']) => {
    const next: ImagePaint = { ...paint, mode }
    // Crop starts from where the image is now; tile starts at a size that shows a few repeats
    if (mode === 'crop' && !paint.crop) {
      const at = imagePlacement({ ...paint, mode: 'fill' }, width, height)
      next.crop = { x: at.x / Math.max(width, 1e-6), y: at.y / Math.max(height, 1e-6), width: at.width / Math.max(width, 1e-6), height: at.height / Math.max(height, 1e-6) }
    }
    if (mode === 'tile' && !paint.tile) next.tile = Math.max(8, Math.round(Math.min(width, height) / 3))
    onChange(next)
  }
  const crop = paint.crop
  return (
    <div className="flex flex-col gap-1.5">
      {kindSelect}
      <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-2">
        <label htmlFor={modeId} className="text-label text-secondary">{t('draw.paint.imageMode')}</label>
        <select id={modeId} className={SELECT} value={paint.mode} onChange={e => setMode(e.target.value as ImagePaint['mode'])}>
          {IMAGE_FILL_MODES.map(m => <option key={m} value={m}>{t(`draw.paint.imageModes.${m}`)}</option>)}
        </select>
      </div>
      {paint.mode === 'crop' && crop && (
        <>
          <div className="grid grid-cols-2 gap-1">
            <NumberField label={t('draw.paint.cropX', { name: label })} short="X" suffix="%" value={pct(crop.x)} onCommit={(v, m) => onChange({ ...paint, crop: { ...crop, x: v / 100 } }, m)} />
            <NumberField label={t('draw.paint.cropY', { name: label })} short="Y" suffix="%" value={pct(crop.y)} onCommit={(v, m) => onChange({ ...paint, crop: { ...crop, y: v / 100 } }, m)} />
          </div>
          <NumberField label={t('draw.paint.cropScale', { name: label })} short="W" suffix="%" min={5} max={5000} value={pct(crop.width)}
            onCommit={(v, m) => {
              // The image keeps its proportions, so its height follows its width
              const w = v / 100
              onChange({ ...paint, crop: { ...crop, width: w, height: (w * width) / Math.max(paint.aspect, 1e-6) / Math.max(height, 1e-6) } }, m)
            }} />
        </>
      )}
      {paint.mode === 'tile' && (
        <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-2">
          <span className="text-label text-secondary">{t('draw.paint.tileWidth')}</span>
          <NumberField label={t('draw.paint.tileWidthOf', { name: label })} suffix="px" min={1} max={10_000} value={paint.tile ?? 128}
            onCommit={(v, m) => onChange({ ...paint, tile: v }, m)} />
        </div>
      )}
      {pickImage && (
        <Button type="button" size="sm" variant="ghost" className="self-start" onClick={async () => {
          const picked = await pickImage()
          if (picked) onChange({ ...paint, asset: picked.asset, aspect: picked.aspect })
        }}>
          <Glyph name="image" className="size-3.5" /> {t('draw.paint.replaceImage')}
        </Button>
      )}
      <OpacityRow label={label} value={paint.opacity} onChange={(v, m) => onChange({ ...paint, opacity: v }, m)} />
    </div>
  )
}
