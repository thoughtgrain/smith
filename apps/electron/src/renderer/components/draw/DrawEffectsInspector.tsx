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
  BLEND_MODES, defaultGrid,
  type BlendMode, type DrawNode, type Effect, type FrameNode, type LayoutGrid, type Op, type ShadowEffect,
} from '@craft-agent/draw'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import type { DrawingEditor } from './useDrawingEditor'
import { ColorField, NumberField } from './DrawInspector'

const SELECT = 'h-control min-w-0 rounded-md border border-control bg-background px-2 text-label-sm outline-none focus-visible:ring-2 focus-visible:ring-focus'

function Header({ title, onAdd, addLabel }: { title: string; onAdd: () => void; addLabel: string }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <h3 className="text-label-sm font-semibold text-secondary">{title}</h3>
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

const EFFECT_KINDS = ['drop-shadow', 'inner-shadow', 'layer-blur', 'background-blur'] as const

function newEffect(kind: Effect['type']): Effect {
  if (kind === 'layer-blur' || kind === 'background-blur') return { type: kind, radius: kind === 'layer-blur' ? 4 : 16, visible: true }
  return { type: kind, color: '#000000', opacity: kind === 'drop-shadow' ? 0.25 : 0.15, x: 0, y: kind === 'drop-shadow' ? 4 : 2, blur: kind === 'drop-shadow' ? 12 : 4, spread: 0, visible: true }
}

/** Swaps an effect's kind, keeping what carries over (a shadow's colour and offsets, a blur's radius) */
function changeKind(e: Effect, kind: Effect['type']): Effect {
  const fresh = newEffect(kind)
  if ('radius' in e && 'radius' in fresh) return { ...fresh, radius: e.radius, visible: e.visible }
  if ('color' in e && 'color' in fresh) return { ...e, type: fresh.type } as ShadowEffect
  return { ...fresh, visible: e.visible }
}

export function EffectsSection({ editor, node }: { editor: DrawingEditor; node: DrawNode }) {
  const { t } = useTranslation()
  const effects = node.effects ?? []
  const save = (next: Effect[], merge?: string) =>
    editor.commit([{ type: 'set', id: node.id, props: { effects: next.length ? next : undefined } }], t('draw.action.effects'), merge)
  const edit = (i: number, patch: Partial<ShadowEffect> | { radius: number } | { visible: boolean }, merge?: string) =>
    save(effects.map((e, j) => (j === i ? ({ ...e, ...patch } as Effect) : e)), merge)
  const label = (i: number) => t('draw.inspector.effectN', { n: i + 1 })

  return (
    <section aria-label={t('draw.inspector.effects')} className="border-b border-subtle px-4 py-3">
      <Header title={t('draw.inspector.effects')} addLabel={t('draw.inspector.addEffect')}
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
            {'radius' in e ? (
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
      <Header title={t('draw.inspector.layoutGrid')} addLabel={t('draw.inspector.addGrid')}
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
