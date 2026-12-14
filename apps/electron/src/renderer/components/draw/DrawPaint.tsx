/**
 * One fill, edited: its kind (solid, linear, radial, mesh) and everything about it as labelled
 * fields, so a gradient can be made exactly by keyboard. "Edit on canvas" shows its handles on the
 * canvas for dragging: a linear gradient's two ends, a radial one's center and radii, a mesh's points.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import {
  linearAngle, linearAtAngle, makeMesh, meshPoint, representativeColor, sortedStops,
  type GradientStop, type Hex, type MeshPaint, type Paint,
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
  const stops: GradientStop[] = p.type === 'linear' || p.type === 'radial'
    ? p.stops
    : [{ offset: 0, color: base, opacity: 1 }, { offset: 1, color: shade(base, -0.45), opacity: 1 }]
  switch (kind) {
    case 'solid': return { type: 'solid', color: base, opacity: p.opacity }
    case 'linear': return { type: 'linear', ...linearAtAngle(180), stops, opacity: p.opacity }
    case 'radial': return { type: 'radial', center: { x: 0.5, y: 0.5 }, radius: { x: 0.5, y: 0.5 }, stops, opacity: p.opacity }
    case 'mesh': {
      const m = makeMesh(3, 3, [base, shade(base, 0.5), shade(base, -0.5), shade(base, -0.2)])
      return { ...m, opacity: p.opacity }
    }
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
}

export function PaintField({ label, paint, onChange, kinds = ['solid', 'linear', 'radial', 'mesh'], width, height, editing, onEditOnCanvas }: Props) {
  const { t } = useTranslation()
  const kindId = React.useId()
  const pct = (n: number) => Math.round(n * 1000) / 10

  const kindSelect = (
    <div className="flex flex-col items-stretch gap-1.5">
      <label htmlFor={kindId} className="sr-only">{t('draw.paint.kindOf', { name: label })}</label>
      <select id={kindId} className={SELECT} value={paint.type} onChange={e => onChange(convertPaint(paint, e.target.value as Paint['type']))}>
        {kinds.map(k => <option key={k} value={k}>{t(`draw.paint.kind.${k}`)}</option>)}
      </select>
      {paint.type !== 'solid' && (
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

  // Linear and radial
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

function OpacityRow({ label, value, onChange }: { label: string; value: number; onChange: (v: number, merge?: string) => void }) {
  const { t } = useTranslation()
  return (
    <div className="grid grid-cols-[88px_1fr] items-center gap-2">
      <span className="text-label text-secondary">{t('draw.inspector.opacity')}</span>
      <NumberField label={t('draw.inspector.opacityOf', { name: label })} min={0} max={100} suffix="%" value={Math.round(value * 100)} onCommit={(v, merge) => onChange(v / 100, merge)} />
    </div>
  )
}
