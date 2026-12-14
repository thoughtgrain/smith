/**
 * Inspector sections for effects (drop and inner shadows, layer and background blur), blend modes
 * and layout grids. Same pattern as the rest of the inspector: every value is a labelled field,
 * arrow keys step numbers, and a run of steps is one undo.
 *
 * Each effect and grid has its own show/hide switch, like Figma's eye toggle, so you can compare
 * with and without it without losing its settings.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import {
  BLEND_MODES, SCATTER_BRUSHES, STRETCH_BRUSHES, defaultGrid,
  type BlendMode, type DrawNode, type Effect, type FrameNode, type LayoutGrid, type Op, type ShadowEffect, type Stroke, type StrokeBrush,
} from '@craft-agent/draw'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import type { DrawingEditor } from './useDrawingEditor'
import { ColorField, NumberField } from './DrawInspector'
import { StylePicker } from './DrawTokens'

const SELECT = 'h-control min-w-0 rounded-md border border-control bg-background px-2 text-label-sm outline-none focus-visible:ring-2 focus-visible:ring-focus'

function Header({ title, onAdd, addLabel, extra }: { title: string; onAdd: () => void; addLabel: string; extra?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <h3 className="text-label-sm font-semibold text-secondary">{title}</h3>
      <span className="ml-auto flex min-w-0 items-center gap-0.5">{extra}</span>
      <Button type="button" size="sm" variant="ghost" className="size-6 p-0" aria-label={addLabel} title={addLabel} onClick={onAdd}>
        <Glyph name="plus" className="size-3.5" />
      </Button>
    </div>
  )
}

/** One item's header row: kind picker, visibility, remove */
function ItemRow({ children, visible, onVisible, onRemove, name }: {
  children: React.ReactNode
  visible: boolean
  onVisible: (v: boolean) => void
  onRemove: () => void
  name: string
}) {
  const { t } = useTranslation()
  return (
    <div className="flex items-center gap-1">
      <div className="min-w-0 flex-1">{children}</div>
      <Button type="button" size="sm" variant="ghost" className="size-6 shrink-0 p-0" aria-pressed={visible}
        aria-label={t('draw.inspector.showNamed', { name })} title={visible ? t('draw.inspector.hide') : t('draw.inspector.show')} onClick={() => onVisible(!visible)}>
        <Glyph name={visible ? 'eye' : 'eye-off'} className="size-3.5" />
      </Button>
      <Button type="button" size="sm" variant="ghost" className="size-6 shrink-0 p-0"
        aria-label={t('draw.inspector.removeNamed', { name })} title={t('draw.inspector.remove')} onClick={onRemove}>
        <Glyph name="minus" className="size-3.5" />
      </Button>
    </div>
  )
}

/** Blend mode, shown in the Appearance section next to opacity */
export function BlendField({ editor, nodes }: { editor: DrawingEditor; nodes: DrawNode[] }) {
  const { t } = useTranslation()
  const modes = new Set(nodes.map(n => n.blendMode ?? 'normal'))
  const value = modes.size === 1 ? [...modes][0]! : ''
  return (
    <select aria-label={t('draw.inspector.blend')} value={value} className={SELECT}
      onChange={e => {
        const mode = e.target.value as BlendMode
        editor.commit(nodes.filter(n => !n.locked).map(n => ({ type: 'set', id: n.id, props: { blendMode: mode === 'normal' ? undefined : mode } } as Op)), t('draw.action.blend'))
      }}>
      {value === '' && <option value="" disabled>{t('draw.inspector.mixed')}</option>}
      {BLEND_MODES.map(m => <option key={m} value={m}>{t(`draw.blend.${m}`)}</option>)}
    </select>
  )
}

const EFFECT_KINDS = ['drop-shadow', 'inner-shadow', 'layer-blur', 'background-blur', 'noise', 'texture'] as const

function newEffect(kind: Effect['type']): Effect {
  if (kind === 'noise') return { type: 'noise', mode: 'mono', color: '#000000', secondColor: '#ffffff', size: 1.5, density: 0.5, opacity: 0.25, visible: true }
  if (kind === 'texture') return { type: 'texture', size: 4, radius: 2, visible: true }
  if (kind === 'layer-blur' || kind === 'background-blur') return { type: kind, radius: kind === 'layer-blur' ? 4 : 16, visible: true }
  return { type: kind, color: '#000000', opacity: kind === 'drop-shadow' ? 0.25 : 0.15, x: 0, y: kind === 'drop-shadow' ? 4 : 2, blur: kind === 'drop-shadow' ? 12 : 4, spread: 0, visible: true }
}

/** Swaps an effect's kind, keeping what carries over (a shadow's colour and offsets, a blur's radius) */
function changeKind(e: Effect, kind: Effect['type']): Effect {
  const fresh = newEffect(kind)
  if (fresh.type === 'noise' || fresh.type === 'texture' || e.type === 'noise' || e.type === 'texture') return { ...fresh, visible: e.visible }
  if ('radius' in e && 'radius' in fresh) return { ...fresh, radius: e.radius, visible: e.visible }
  if ('color' in e && 'color' in fresh) return { ...e, type: fresh.type } as ShadowEffect
  return { ...fresh, visible: e.visible }
}

export function EffectsSection({ editor, node }: { editor: DrawingEditor; node: DrawNode }) {
  const { t } = useTranslation()
  const effects = node.effects ?? []
  const save = (next: Effect[], merge?: string) =>
    editor.commit([{ type: 'set', id: node.id, props: { effects: next.length ? next : undefined } }], t('draw.action.effects'), merge)
  const edit = (i: number, patch: Record<string, unknown>, merge?: string) =>
    save(effects.map((e, j) => (j === i ? ({ ...e, ...patch } as Effect) : e)), merge)
  const label = (i: number) => t('draw.inspector.effectN', { n: i + 1 })

  return (
    <section aria-label={t('draw.inspector.effects')} className="border-b border-subtle px-4 py-3">
      <Header title={t('draw.inspector.effects')} addLabel={t('draw.inspector.addEffect')} extra={<StylePicker editor={editor} nodes={[node]} slot="effect" />}
        onAdd={() => save([...effects, newEffect(effects.length ? 'inner-shadow' : 'drop-shadow')])} />
      {effects.length === 0 && <p className="text-caption text-tertiary">{t('draw.inspector.noEffects')}</p>}
      <div className="flex flex-col gap-3">
        {effects.map((e, i) => (
          <div key={i} className={cn('flex flex-col gap-1.5', !e.visible && 'opacity-60')}>
            <ItemRow name={label(i)} visible={e.visible} onVisible={v => edit(i, { visible: v })} onRemove={() => save(effects.filter((_, j) => j !== i))}>
              <select aria-label={t('draw.inspector.effectKindOf', { name: label(i) })} value={e.type} className={cn(SELECT, 'w-full')}
                onChange={ev => save(effects.map((x, j) => (j === i ? changeKind(x, ev.target.value as Effect['type']) : x)))}>
                {EFFECT_KINDS.map(k => <option key={k} value={k}>{t(`draw.effect.${k}`)}</option>)}
              </select>
            </ItemRow>
            {e.type === 'noise' ? (
              <>
                <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-2">
                  <span className="text-label text-secondary">{t('draw.inspector.noiseMode')}</span>
                  <select aria-label={t('draw.inspector.noiseModeOf', { name: label(i) })} value={e.mode} className={cn(SELECT, 'w-full')} onChange={ev => edit(i, { mode: ev.target.value })}>
                    <option value="mono">{t('draw.inspector.noiseMono')}</option>
                    <option value="duo">{t('draw.inspector.noiseDuo')}</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <NumberField label={t('draw.inspector.grainSizeOf', { name: label(i) })} short={t('draw.inspector.sizeShort')} min={0.1} max={100} step={0.5} value={e.size} onCommit={(v, m) => edit(i, { size: v }, m)} />
                  <NumberField label={t('draw.inspector.densityOf', { name: label(i) })} short="%" min={0} max={100} value={Math.round(e.density * 100)} onCommit={(v, m) => edit(i, { density: v / 100 }, m)} />
                </div>
                <ColorField label={t('draw.inspector.shadowColorOf', { name: label(i) })} paint={{ type: 'solid', color: e.color, opacity: e.opacity }} onChange={(p, m) => edit(i, { color: p.color, opacity: p.opacity }, m)} />
                {e.mode === 'duo' && (
                  <ColorField label={t('draw.inspector.secondColorOf', { name: label(i) })} paint={{ type: 'solid', color: e.secondColor, opacity: e.opacity }} onChange={(p, m) => edit(i, { secondColor: p.color, opacity: p.opacity }, m)} />
                )}
              </>
            ) : e.type === 'texture' ? (
              <div className="grid grid-cols-2 gap-2">
                <NumberField label={t('draw.inspector.grainSizeOf', { name: label(i) })} short={t('draw.inspector.sizeShort')} min={0.1} max={200} step={0.5} value={e.size} onCommit={(v, m) => edit(i, { size: v }, m)} />
                <NumberField label={t('draw.inspector.roughnessOf', { name: label(i) })} short="↯" min={0} max={200} step={0.5} value={e.radius} onCommit={(v, m) => edit(i, { radius: v }, m)} />
              </div>
            ) : 'radius' in e ? (
              <NumberField label={t('draw.inspector.blurOf', { name: label(i) })} short={t('draw.inspector.blurShort')} min={0} max={250} value={e.radius}
                onCommit={(v, m) => edit(i, { radius: v }, m)} />
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <NumberField label={t('draw.inspector.shadowX', { name: label(i) })} short="X" min={-1000} max={1000} value={e.x} onCommit={(v, m) => edit(i, { x: v }, m)} />
                  <NumberField label={t('draw.inspector.shadowY', { name: label(i) })} short="Y" min={-1000} max={1000} value={e.y} onCommit={(v, m) => edit(i, { y: v }, m)} />
                  <NumberField label={t('draw.inspector.blurOf', { name: label(i) })} short={t('draw.inspector.blurShort')} min={0} max={250} value={e.blur} onCommit={(v, m) => edit(i, { blur: v }, m)} />
                  <NumberField label={t('draw.inspector.spreadOf', { name: label(i) })} short={t('draw.inspector.spreadShort')} min={-250} max={250} value={e.spread} onCommit={(v, m) => edit(i, { spread: v }, m)} />
                </div>
                <ColorField label={t('draw.inspector.shadowColorOf', { name: label(i) })}
                  paint={{ type: 'solid', color: e.color, opacity: e.opacity }}
                  onChange={(p, m) => edit(i, { color: p.color, opacity: p.opacity }, m)} />
              </>
            )}
          </div>
        ))}
      </div>
      {effects.some(e => e.type === 'background-blur' && e.visible) && (
        <p className="mt-2 text-caption text-tertiary">{t('draw.inspector.backgroundBlurHint')}</p>
      )}
    </section>
  )
}

const GRID_KINDS = ['columns', 'rows', 'grid'] as const

export function LayoutGridSection({ editor, frame }: { editor: DrawingEditor; frame: FrameNode }) {
  const { t } = useTranslation()
  const grids = frame.grids ?? []
  const save = (next: LayoutGrid[], merge?: string) =>
    editor.commit([{ type: 'set', id: frame.id, props: { grids: next.length ? next : undefined } }], t('draw.action.grids'), merge)
  const edit = (i: number, patch: Partial<LayoutGrid>, merge?: string) => save(grids.map((g, j) => (j === i ? { ...g, ...patch } : g)), merge)
  const label = (i: number) => t('draw.inspector.gridN', { n: i + 1 })

  return (
    <section aria-label={t('draw.inspector.layoutGrid')} className="border-b border-subtle px-4 py-3">
      <Header title={t('draw.inspector.layoutGrid')} addLabel={t('draw.inspector.addGrid')} extra={<StylePicker editor={editor} nodes={[frame]} slot="grid" />}
        onAdd={() => {
          save([...grids, defaultGrid(frame.width)])
          if (!editor.showGrids) editor.setShowGrids(true)
        }} />
      {grids.length === 0 && <p className="text-caption text-tertiary">{t('draw.inspector.noGrids')}</p>}
      <div className="flex flex-col gap-3">
        {grids.map((g, i) => (
          <div key={i} className={cn('flex flex-col gap-1.5', !g.visible && 'opacity-60')}>
            <ItemRow name={label(i)} visible={g.visible} onVisible={v => edit(i, { visible: v })} onRemove={() => save(grids.filter((_, j) => j !== i))}>
              <select aria-label={t('draw.inspector.gridKindOf', { name: label(i) })} value={g.kind} className={cn(SELECT, 'w-full')}
                onChange={e => {
                  const kind = e.target.value as LayoutGrid['kind']
                  edit(i, kind === 'grid' ? { kind, size: g.size || 8 } : { kind, size: g.kind === 'grid' ? 0 : g.size })
                }}>
                {GRID_KINDS.map(k => <option key={k} value={k}>{t(`draw.grid.${k}`)}</option>)}
              </select>
            </ItemRow>
            {g.kind === 'grid' ? (
              <NumberField label={t('draw.inspector.gridSizeOf', { name: label(i) })} short={t('draw.inspector.sizeShort')} min={1} max={1000} value={g.size}
                onCommit={(v, m) => edit(i, { size: v }, m)} />
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <NumberField label={t('draw.inspector.gridCountOf', { name: label(i) })} short="#" min={1} max={100} value={g.count} onCommit={(v, m) => edit(i, { count: Math.round(v) }, m)} />
                <NumberField label={t('draw.inspector.gridGutterOf', { name: label(i) })} short={t('draw.inspector.gutterShort')} min={0} max={1000} value={g.gutter} onCommit={(v, m) => edit(i, { gutter: v }, m)} />
                <NumberField label={t('draw.inspector.gridMarginOf', { name: label(i) })} short={t('draw.inspector.marginShort')} min={0} max={1000} value={g.margin} disabled={g.size > 0}
                  onCommit={(v, m) => edit(i, { margin: v }, m)} />
                <NumberField label={t('draw.inspector.gridWidthOf', { name: label(i) })} short={t('draw.inspector.sizeShort')} min={0} max={10000} value={g.size}
                  onCommit={(v, m) => edit(i, { size: v }, m)} />
              </div>
            )}
            <ColorField label={t('draw.inspector.gridColorOf', { name: label(i) })} paint={{ type: 'solid', color: g.color, opacity: g.opacity }}
              onChange={(p, m) => edit(i, { color: p.color, opacity: p.opacity }, m)} />
          </div>
        ))}
      </div>
      {grids.length > 0 && (
        <label className="mt-2 flex items-center justify-between gap-2 text-label text-secondary">
          {t('draw.inspector.showGrids')}
          <Switch checked={editor.showGrids} onCheckedChange={editor.setShowGrids} />
        </label>
      )}
      {grids.some(g => g.kind !== 'grid') && <p className="mt-2 text-caption text-tertiary">{t('draw.inspector.gridHint')}</p>}
    </section>
  )
}

/** The brushes in the order the picker shows them: stretch, then scatter */
export const BRUSH_CHOICES = [
  ...STRETCH_BRUSHES.map(p => ({ id: `stretch:${p}`, brush: { type: 'stretch', preset: p } as StrokeBrush })),
  ...SCATTER_BRUSHES.map(p => ({ id: `scatter:${p}`, brush: { type: 'scatter', preset: p, spacing: p === 'dots' ? 1.6 : 2, sizeJitter: 0.35, rotationJitter: p === 'confetti' || p === 'stars' ? 1 : 0.15 } as StrokeBrush })),
]

export const brushId = (b: StrokeBrush | undefined) => (b ? `${b.type}:${b.preset}` : 'none')

/**
 * A path stroke's brush and wobble, under its colour and width. A brush is a select of named
 * presets (with their own settings for scatter); the wobble is a switch with its two numbers.
 */
export function BrushFields({ stroke, name, onChange }: { stroke: Stroke; name: string; onChange: (s: Stroke, merge?: string) => void }) {
  const { t } = useTranslation()
  const b = stroke.brush
  return (
    <>
      <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-2">
        <span className="text-label text-secondary">{t('draw.brush.label')}</span>
        <select aria-label={t('draw.brush.of', { name })} value={brushId(b)} className={cn(SELECT, 'w-full')}
          onChange={e => {
            const pick = BRUSH_CHOICES.find(c => c.id === e.target.value)?.brush
            onChange({ ...stroke, brush: pick, ...(pick && stroke.width < 3 ? { width: 6 } : {}) })
          }}>
          <option value="none">{t('draw.brush.none')}</option>
          <optgroup label={t('draw.brush.stretch')}>
            {STRETCH_BRUSHES.map(p => <option key={p} value={`stretch:${p}`}>{t(`draw.brush.preset.${p}`)}</option>)}
          </optgroup>
          <optgroup label={t('draw.brush.scatter')}>
            {SCATTER_BRUSHES.map(p => <option key={p} value={`scatter:${p}`}>{t(`draw.brush.preset.${p}`)}</option>)}
          </optgroup>
        </select>
      </div>
      {b?.type === 'scatter' && (
        <div className="grid grid-cols-3 gap-1">
          <NumberField label={t('draw.brush.spacingOf', { name })} short="↔" min={0.2} max={20} step={0.1} value={b.spacing} onCommit={(v, m) => onChange({ ...stroke, brush: { ...b, spacing: v } }, m)} />
          <NumberField label={t('draw.brush.sizeJitterOf', { name })} short="±" suffix="%" min={0} max={100} value={Math.round(b.sizeJitter * 100)} onCommit={(v, m) => onChange({ ...stroke, brush: { ...b, sizeJitter: v / 100 } }, m)} />
          <NumberField label={t('draw.brush.turnJitterOf', { name })} short="↻" suffix="%" min={0} max={100} value={Math.round(b.rotationJitter * 100)} onCommit={(v, m) => onChange({ ...stroke, brush: { ...b, rotationJitter: v / 100 } }, m)} />
        </div>
      )}
      <label className="flex items-center justify-between gap-2 text-label text-secondary">
        {t('draw.brush.dynamic')}
        <Switch checked={!!stroke.dynamic} aria-label={t('draw.brush.dynamicOf', { name })}
          onCheckedChange={on => onChange({ ...stroke, dynamic: on ? { wiggle: Math.max(2, stroke.width * 0.8), frequency: 4 } : undefined })} />
      </label>
      {stroke.dynamic && (
        <div className="grid grid-cols-2 gap-1">
          <NumberField label={t('draw.brush.wiggleOf', { name })} short="~" min={0} max={500} value={stroke.dynamic.wiggle} onCommit={(v, m) => onChange({ ...stroke, dynamic: { ...stroke.dynamic!, wiggle: v } }, m)} />
          <NumberField label={t('draw.brush.frequencyOf', { name })} short="ƒ" min={0.1} max={50} step={0.5} value={stroke.dynamic.frequency} onCommit={(v, m) => onChange({ ...stroke, dynamic: { ...stroke.dynamic!, frequency: v } }, m)} />
        </div>
      )}
    </>
  )
}
