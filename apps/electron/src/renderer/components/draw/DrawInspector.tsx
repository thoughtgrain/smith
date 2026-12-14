/**
 * The inspector: every property of the selection as a labelled field, so anything the canvas does
 * by pointer can also be typed (2.1.1). Number fields take Up and Down (Shift for 10) and commit on
 * Return or leaving the field; a run of arrow presses is one undo step.
 *
 * With nothing selected it shows the page and the drawing's accessibility checks, each with a
 * button that selects the layer it's about.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Glyph } from '@craft-agent/ui'
import {
  align, checkDrawing, distribute, getNode, getPage, isLargeText, moveBy, resizeSelection, rotateBy, topmostOf, unionBounds,
  worldMatrix as worldMatrixOf,
  VERTICAL_ALIGNS,
  type Alignment, type DrawNode, type Op, type SolidPaint, type Stroke, type TextCase, type TextNode,
} from '@craft-agent/draw'
import { Button } from '@/components/ui/button'
import { ColorPicker } from '@/components/ui/color-picker'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import type { DrawingEditor } from './useDrawingEditor'
import { TYPE_GLYPH } from './DrawLayers'
import { BooleanButtons, ExportSection, chooseImageFile, importImage } from './DrawActions'
import { PaintField } from './DrawPaint'
import { AutoLayoutSection, ElementSection, SizingSection } from './DrawLayoutInspector'
import { BlendField, BrushFields, EffectsSection, LayoutGridSection } from './DrawEffectsInspector'
import { ConstraintsSection, LimitsFields, takesConstraints } from './DrawConstraints'
import { Bindable, ModesSection, StylePicker } from './DrawTokens'

const r2 = (n: number) => Math.round(n * 100) / 100

/** #abc, abc, #AABBCC → #aabbcc, or null */
export function normalizeHex(value: string): string | null {
  const v = value.trim().replace(/^#/, '').toLowerCase()
  if (/^[0-9a-f]{3}$/.test(v)) return `#${v.split('').map(c => c + c).join('')}`
  if (/^[0-9a-f]{6}$/.test(v)) return `#${v}`
  return null
}

export function Section({ title, children, actions }: { title: string; children: React.ReactNode; actions?: React.ReactNode }) {
  const id = React.useId()
  return (
    <section aria-labelledby={id} className="border-b border-subtle px-4 py-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 id={id} className="text-label-sm font-semibold text-secondary">{title}</h3>
        {actions}
      </div>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  )
}

interface NumberFieldProps {
  label: string
  value: number | null
  onCommit: (value: number, merge?: string) => void
  min?: number
  max?: number
  step?: number
  suffix?: string
  /** A short visible label inside the field (X, W, °) */
  short?: string
  disabled?: boolean
  /** The field may be emptied; this is called when it is */
  onClear?: () => void
  placeholder?: string
}

export function NumberField({ label, value, onCommit, min, max, step = 1, suffix, short, disabled, onClear, placeholder }: NumberFieldProps) {
  const id = React.useId()
  const shown = value === null ? '' : String(r2(value))
  const [text, setText] = React.useState(shown)
  const merge = React.useRef(`field:${id}:${Date.now()}`)
  React.useEffect(() => setText(shown), [shown])
  const clamp = (n: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n))
  const commit = (raw: string) => {
    const n = Number(raw.replace(',', '.'))
    if (raw.trim() === '' && onClear) {
      if (value !== null) onClear()
      return
    }
    if (raw.trim() === '' || !Number.isFinite(n)) return setText(shown)
    onCommit(clamp(n))
  }
  return (
    <div className="relative flex min-w-0 items-center">
      {short && <span aria-hidden="true" className="pointer-events-none absolute left-2 text-label-sm text-tertiary">{short}</span>}
      <Input
        id={id}
        aria-label={label}
        title={label}
        inputMode="decimal"
        disabled={disabled}
        value={text}
        placeholder={placeholder ?? (value === null ? '—' : undefined)}
        onChange={e => setText(e.target.value)}
        onBlur={e => commit(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') commit((e.target as HTMLInputElement).value)
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            const base = value ?? 0
            const next = clamp(base + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1))
            onCommit(next, merge.current)
          }
        }}
        className={cn('h-control min-w-0 font-mono text-label-sm tabular-nums', short && (short.length > 1 ? 'pl-8' : 'pl-6'), suffix && 'pr-6')}
      />
      {suffix && <span aria-hidden="true" className="pointer-events-none absolute right-2 text-label-sm text-tertiary">{suffix}</span>}
    </div>
  )
}

export function ColorField({ label, paint, onChange }: { label: string; paint: SolidPaint; onChange: (p: SolidPaint, merge?: string) => void }) {
  const { t } = useTranslation()
  const [hex, setHex] = React.useState(paint.color)
  React.useEffect(() => setHex(paint.color), [paint.color])
  const merge = React.useRef(`color:${label}:${Date.now()}`)
  return (
    <div className="grid grid-cols-[28px_minmax(5.5rem,1fr)_64px] items-center gap-1.5">
      <ColorPicker
        value={paint.color}
        ariaLabel={t('draw.inspector.pickColor', { name: label })}
        onChange={c => { const v = normalizeHex(c); if (v) onChange({ ...paint, color: v }, merge.current) }}
      />
      <Input
        aria-label={t('draw.inspector.hexOf', { name: label })}
        value={hex}
        onChange={e => setHex(e.target.value)}
        onBlur={() => { const v = normalizeHex(hex); if (v) onChange({ ...paint, color: v }); else setHex(paint.color) }}
        onKeyDown={e => { if (e.key === 'Enter') { const v = normalizeHex(hex); if (v) onChange({ ...paint, color: v }) } }}
        className="h-control font-mono text-label-sm"
      />
      <NumberField
        label={t('draw.inspector.opacityOf', { name: label })}
        value={Math.round(paint.opacity * 100)}
        min={0}
        max={100}
        suffix="%"
        onCommit={(v, m) => onChange({ ...paint, opacity: v / 100 }, m)}
      />
    </div>
  )
}

export function Row({ children, label }: { children: React.ReactNode; label?: string }) {
  return (
    // Selects size to their longest option, so they're held to the column instead of pushing past it
    <div className={cn('grid items-center gap-2 [&>select]:w-full [&>select]:min-w-0', label ? 'grid-cols-[88px_minmax(0,1fr)]' : 'grid-cols-2')}>
      {label && <span className="text-label text-secondary">{label}</span>}
      {children}
    </div>
  )
}

const ALIGNMENTS = [
  ['left', 'align-left'], ['center-h', 'align-center-h'], ['right', 'align-right'],
  ['top', 'align-top'], ['center-v', 'align-center-v'], ['bottom', 'align-bottom'],
] as const satisfies readonly (readonly [Alignment, string])[]

const FONTS = ['Helvetica Neue', 'Avenir Next', 'Georgia', 'Iowan Old Style', 'Charter', 'Menlo', 'SF Pro Text', 'Gill Sans', 'Futura', 'Baskerville', 'Palatino', 'Optima']
const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900]

export function DrawInspector({ editor }: { editor: DrawingEditor }) {
  const { t } = useTranslation()
  const { doc, selection, commit } = editor
  const ids = topmostOf(doc, selection).filter(id => getNode(doc, id))
  const nodes = ids.map(id => getNode(doc, id)!)
  const one = nodes.length === 1 ? nodes[0]! : null

  const set = (props: Record<string, unknown>, label: string, merge?: string, targets: DrawNode[] = nodes) =>
    commit(targets.filter(n => !n.locked || 'locked' in props).map(n => ({ type: 'set', id: n.id, props } as Op)), label, merge)

  if (nodes.length === 0) return <NothingSelected editor={editor} />

  const box = unionBounds(doc, ids)!
  const locked = nodes.some(n => n.locked)

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto">
      <div className="flex items-center gap-2 border-b border-subtle px-4 py-3">
        {one && <Glyph name={TYPE_GLYPH[one.type]} className="size-4 shrink-0 text-tertiary" />}
        <p className="min-w-0 flex-1 truncate text-label font-semibold">
          {one ? one.name : t('draw.inspector.layersSelected', { count: nodes.length })}
        </p>
        {locked && <span className="inline-flex items-center gap-1 text-label-sm text-secondary"><Glyph name="lock" className="size-3.5" />{t('draw.inspector.locked')}</span>}
      </div>

      <Section title={t('draw.inspector.arrange')}>
        <div role="toolbar" aria-label={t('draw.inspector.alignTools')} className="flex flex-wrap gap-1">
          {ALIGNMENTS.map(([a, glyph]) => (
            <Button key={a} type="button" variant="ghost" size="sm" className="size-8 p-0" disabled={locked}
              aria-label={t(`draw.align.${a}`)} title={t(`draw.align.${a}`)}
              onClick={() => commit(align(doc, ids, a), t('draw.action.align'))}>
              <Glyph name={glyph} className="size-4" />
            </Button>
          ))}
          <Button type="button" variant="ghost" size="sm" className="size-8 p-0" disabled={nodes.length < 3 || locked}
            aria-label={t('draw.align.distributeH')} title={t('draw.align.distributeH')}
            onClick={() => commit(distribute(doc, ids, 'h'), t('draw.action.distribute'))}>
            <Glyph name="distribute-h" className="size-4" />
          </Button>
          <Button type="button" variant="ghost" size="sm" className="size-8 p-0" disabled={nodes.length < 3 || locked}
            aria-label={t('draw.align.distributeV')} title={t('draw.align.distributeV')}
            onClick={() => commit(distribute(doc, ids, 'v'), t('draw.action.distribute'))}>
            <Glyph name="distribute-v" className="size-4" />
          </Button>
        </div>
        <BooleanButtons editor={editor} />
      </Section>

      <Section title={t('draw.inspector.layout')}>
        <Row>
          <NumberField label={t('draw.inspector.x')} short="X" value={box.x} disabled={locked} onCommit={(v, m) => commit(moveBy(doc, ids, v - box.x, 0), t('draw.action.move'), m)} />
          <NumberField label={t('draw.inspector.y')} short="Y" value={box.y} disabled={locked} onCommit={(v, m) => commit(moveBy(doc, ids, 0, v - box.y), t('draw.action.move'), m)} />
        </Row>
        <Row>
          <Bindable editor={editor} nodes={nodes} path="width" label={t('draw.inspector.width')}>
            <NumberField label={t('draw.inspector.width')} short="W" min={1} value={one ? one.width : box.width} disabled={locked}
              onCommit={(v, m) => commit(one ? sizeOps(doc, one, v, one.height) : resizeSelection(doc, ids, 'e', { x: box.x + v, y: 0 }), t('draw.action.resize'), m)} />
          </Bindable>
          <Bindable editor={editor} nodes={nodes} path="height" label={t('draw.inspector.height')}>
            <NumberField label={t('draw.inspector.height')} short="H" min={1} value={one ? one.height : box.height} disabled={locked}
              onCommit={(v, m) => commit(one ? sizeOps(doc, one, one.width, v) : resizeSelection(doc, ids, 's', { x: 0, y: box.y + v }), t('draw.action.resize'), m)} />
          </Bindable>
        </Row>
        <Row>
          <NumberField label={t('draw.inspector.rotation')} short="°" value={one ? one.rotation : null} disabled={locked || !one}
            onCommit={(v, m) => one && commit(rotateBy(doc, [one.id], v - one.rotation), t('draw.action.rotate'), m)} />
          {one && (one.type === 'rect' || one.type === 'frame') ? (
            <Bindable editor={editor} nodes={nodes} path="radius" label={t('draw.inspector.radius')}>
              <NumberField label={t('draw.inspector.radius')} short="R" min={0} value={typeof one.radius === 'number' ? one.radius : one.radius[0]} disabled={locked}
                onCommit={(v, m) => set({ radius: v }, t('draw.action.radius'), m)} />
            </Bindable>
          ) : <span />}
        </Row>
        {one && !locked && <LimitsFields editor={editor} node={one} />}
        {one?.type === 'frame' && (
          <label className="flex items-center justify-between gap-2 text-label text-secondary">
            {t('draw.inspector.clip')}
            <Switch checked={one.clip} onCheckedChange={v => set({ clip: v }, t('draw.action.clip'))} />
          </label>
        )}
      </Section>

      {one && takesConstraints(doc, one) && <ConstraintsSection editor={editor} node={one} />}
      {one?.type === 'frame' && <ModesSection editor={editor} targetId={one.id} inherited />}
      {one?.type === 'frame' && <AutoLayoutSection editor={editor} frame={one} />}
      {one?.type === 'frame' && <LayoutGridSection editor={editor} frame={one} />}
      {one && <SizingSection editor={editor} node={one} />}

      <Section title={t('draw.inspector.appearance')}>
        <Row label={t('draw.inspector.opacity')}>
          <Bindable editor={editor} nodes={nodes} path="opacity" label={t('draw.inspector.opacity')}>
            <NumberField label={t('draw.inspector.opacity')} min={0} max={100} suffix="%" value={one ? Math.round(one.opacity * 100) : null}
              onCommit={(v, m) => set({ opacity: v / 100 }, t('draw.action.opacity'), m)} />
          </Bindable>
        </Row>
        <Row label={t('draw.inspector.blend')}>
          <BlendField editor={editor} nodes={nodes} />
        </Row>
      </Section>

      {nodes.every(n => n.type !== 'group' && n.type !== 'image') && (
        <PaintSection editor={editor} nodes={nodes} />
      )}

      {one && <EffectsSection editor={editor} node={one} />}

      {one?.type === 'text' && <TextSection editor={editor} node={one} />}

      {one?.type === 'image' && (
        <Section title={t('draw.inspector.image')}>
          <Row label={t('draw.inspector.fit')}>
            <select aria-label={t('draw.inspector.fit')} value={one.fit} onChange={e => set({ fit: e.target.value }, t('draw.action.fit'))}
              className="h-control rounded-md border border-control bg-background px-2 text-label outline-none focus-visible:ring-2 focus-visible:ring-focus">
              <option value="fill">{t('draw.fit.fill')}</option>
              <option value="fit">{t('draw.fit.fit')}</option>
              <option value="stretch">{t('draw.fit.stretch')}</option>
            </select>
          </Row>
        </Section>
      )}

      {one?.type === 'path' && (
        <Section title={t('draw.inspector.path')}>
          <Row label={t('draw.inspector.fillRule')}>
            <select aria-label={t('draw.inspector.fillRule')} value={one.fillRule} onChange={e => set({ fillRule: e.target.value }, t('draw.action.fillRule'))}
              className="h-control rounded-md border border-control bg-background px-2 text-label outline-none focus-visible:ring-2 focus-visible:ring-focus">
              <option value="nonzero">{t('draw.fillRule.nonzero')}</option>
              <option value="evenodd">{t('draw.fillRule.evenodd')}</option>
            </select>
          </Row>
          <p className="text-caption text-tertiary">{t('draw.inspector.pointsHint')}</p>
        </Section>
      )}

      {one && <A11ySection editor={editor} node={one} />}
      {(one?.type === 'frame' || one?.type === 'text') && <ElementSection editor={editor} node={one} />}
      <ExportSection editor={editor} ids={ids} />
    </div>
  )
}

/** Width and height typed for one layer, scaling its content the way a handle drag would */
export function sizeOps(doc: DrawingEditor['doc'], node: DrawNode, width: number, height: number): Op[] {
  const handle = width !== node.width && height !== node.height ? 'se' : width !== node.width ? 'e' : 's'
  // The handle drag that lands on this size, in the layer's own frame
  return resizeSelectionLocal(doc, node, handle, { x: width, y: height })
}

function resizeSelectionLocal(doc: DrawingEditor['doc'], node: DrawNode, handle: 'e' | 's' | 'se', size: { x: number; y: number }): Op[] {
  // The pointer for a handle drag is in page coordinates: map the local corner through the layer.
  const m = worldMatrixOf(doc, node.id)
  const p = { x: m[0] * size.x + m[2] * size.y + m[4], y: m[1] * size.x + m[3] * size.y + m[5] }
  return resizeSelection(doc, [node.id], handle, p)
}


function PaintSection({ editor, nodes }: { editor: DrawingEditor; nodes: DrawNode[] }) {
  const { t } = useTranslation()
  const first = nodes[0]!
  const editAll = (fn: (n: DrawNode) => Record<string, unknown>, label: string, merge?: string) =>
    editor.commit(nodes.filter(n => !n.locked).map(n => ({ type: 'set', id: n.id, props: fn(n) } as Op)), label, merge)
  const fillLabel = (i: number) => t('draw.inspector.fillN', { n: i + 1 })
  const strokeLabel = (i: number) => t('draw.inspector.strokeN', { n: i + 1 })
  const isText = first.type === 'text'
  const pickImage = React.useCallback(async () => {
    const file = await chooseImageFile()
    if (!file) return null
    try {
      const { asset, width, height } = await importImage(editor.workspaceId, editor.slug, file)
      return { asset, aspect: width / Math.max(height, 1) }
    } catch (err) {
      toast.error(t('draw.editor.imageFailed'), { description: err instanceof Error ? err.message : String(err) })
      return null
    }
  }, [editor.workspaceId, editor.slug, t])
  // Layers a pattern can repeat: anything but the layer itself and what it sits inside (those would loop)
  const tileLayers = React.useMemo(() => {
    const doc = editor.doc
    const above = new Set<string>()
    for (let n = getNode(doc, first.parent); n; n = getNode(doc, n.parent)) above.add(n.id)
    return Object.values(doc.nodes)
      .filter(n => n.id !== first.id && !above.has(n.id) && n.type !== 'text')
      .sort((a, b) => (a.type === 'frame' ? 0 : 1) - (b.type === 'frame' ? 0 : 1) || a.name.localeCompare(b.name))
      .slice(0, 300)
      .map(n => ({ id: n.id, name: n.name, width: n.width }))
  }, [editor.doc, first.id, first.parent])

  return (
    <>
      <Section
        title={isText ? t('draw.inspector.textColor') : t('draw.inspector.fill')}
        actions={
          <span className="flex min-w-0 items-center gap-0.5">
            <StylePicker editor={editor} nodes={nodes} slot="fill" />
            {!isText && (
              <Button type="button" size="sm" variant="ghost" className="size-6 p-0" aria-label={t('draw.inspector.addFill')} title={t('draw.inspector.addFill')}
                onClick={() => editAll(n => ({ fills: [...n.fills, { type: 'solid', color: '#d9d6cc', opacity: 1 }] }), t('draw.action.fill'))}>
                <Glyph name="plus" className="size-3.5" />
              </Button>
            )}
          </span>
        }
      >
        {first.fills.length === 0 && <p className="text-caption text-tertiary">{t('draw.inspector.noFill')}</p>}
        {first.fills.map((f, i) => (
          <div key={i} className="flex items-center gap-1">
            <div className="min-w-0 flex-1">
              <Bindable editor={editor} nodes={nodes} path={`fills.${i}`} label={fillLabel(i)}>
              <PaintField
                label={fillLabel(i)}
                paint={f}
                kinds={isText ? ['solid', 'linear', 'radial'] : undefined}
                blend={!isText}
                pickImage={isText ? undefined : pickImage}
                width={first.width}
                height={first.height}
                editing={editor.paintEdit?.id === first.id && editor.paintEdit.index === i}
                onEditOnCanvas={on => editor.setPaintEdit(on ? { id: first.id, index: i } : null)}
                tileLayers={tileLayers}
                onChange={(p, m) => editAll(n => ({ fills: n.fills.map((x, j) => (j === i ? p : x)) }), t('draw.action.fill'), m)}
              />
              </Bindable>
            </div>
            {!isText && (
              <Button type="button" size="sm" variant="ghost" className="size-6 shrink-0 p-0" aria-label={t('draw.inspector.removeNamed', { name: fillLabel(i) })} title={t('draw.inspector.remove')}
                onClick={() => editAll(n => ({ fills: n.fills.filter((_, j) => j !== i) }), t('draw.action.fill'))}>
                <Glyph name="minus" className="size-3.5" />
              </Button>
            )}
          </div>
        ))}
      </Section>
      {!isText && (
        <Section
          title={t('draw.inspector.stroke')}
          actions={
            <span className="flex min-w-0 items-center gap-0.5">
              <StylePicker editor={editor} nodes={nodes} slot="stroke" />
              <Button type="button" size="sm" variant="ghost" className="size-6 p-0" aria-label={t('draw.inspector.addStroke')} title={t('draw.inspector.addStroke')}
                onClick={() => editAll(n => ({ strokes: [...n.strokes, { paint: { type: 'solid', color: '#1f1e1b', opacity: 1 }, width: 1, cap: 'round', join: 'round', dash: [] } satisfies Stroke] }), t('draw.action.stroke'))}>
                <Glyph name="plus" className="size-3.5" />
              </Button>
            </span>
          }
        >
          {first.strokes.length === 0 && <p className="text-caption text-tertiary">{t('draw.inspector.noStroke')}</p>}
          {first.strokes.map((s, i) => (
            <div key={i} className="flex flex-col gap-1.5">
              <div className="flex items-center gap-1">
                <div className="min-w-0 flex-1">
                  <Bindable editor={editor} nodes={nodes} path={`strokes.${i}`} label={strokeLabel(i)}>
                    <ColorField label={strokeLabel(i)} paint={s.paint} onChange={(p, m) => editAll(n => ({ strokes: n.strokes.map((x, j) => (j === i ? { ...x, paint: p } : x)) }), t('draw.action.stroke'), m)} />
                  </Bindable>
                </div>
                <Button type="button" size="sm" variant="ghost" className="size-6 shrink-0 p-0" aria-label={t('draw.inspector.removeNamed', { name: strokeLabel(i) })} title={t('draw.inspector.remove')}
                  onClick={() => editAll(n => ({ strokes: n.strokes.filter((_, j) => j !== i) }), t('draw.action.stroke'))}>
                  <Glyph name="minus" className="size-3.5" />
                </Button>
              </div>
              <Row label={t('draw.inspector.strokeWidth')}>
                <Bindable editor={editor} nodes={nodes} path={`strokes.${i}.width`} label={t('draw.inspector.strokeWidthOf', { name: strokeLabel(i) })}>
                  <NumberField label={t('draw.inspector.strokeWidthOf', { name: strokeLabel(i) })} min={0} max={1000} value={s.width}
                    onCommit={(v, m) => editAll(n => ({ strokes: n.strokes.map((x, j) => (j === i ? { ...x, width: v } : x)) }), t('draw.action.stroke'), m)} />
                </Bindable>
              </Row>
              {first.type !== 'path' && (
                <Row label={t('draw.inspector.strokeAlign')}>
                  <select aria-label={t('draw.inspector.strokeAlignOf', { name: strokeLabel(i) })} value={s.align ?? 'center'}
                    onChange={e => {
                      const align = e.target.value as NonNullable<Stroke['align']>
                      editAll(n => ({ strokes: n.strokes.map((x, j) => (j === i ? { ...x, align: align === 'center' ? undefined : align } : x)) }), t('draw.action.stroke'))
                    }}
                    className="h-control rounded-md border border-control bg-background px-2 text-label-sm outline-none focus-visible:ring-2 focus-visible:ring-focus">
                    <option value="inside">{t('draw.strokeAlign.inside')}</option>
                    <option value="center">{t('draw.strokeAlign.center')}</option>
                    <option value="outside">{t('draw.strokeAlign.outside')}</option>
                  </select>
                </Row>
              )}
              {first.type === 'path' && (
                <BrushFields stroke={s} name={strokeLabel(i)} onChange={(next, m) => editAll(n => ({ strokes: n.strokes.map((x, j) => (j === i ? next : x)) }), t('draw.action.stroke'), m)} />
              )}
              <Row label={t('draw.inspector.dash')}>
                <label className="flex items-center justify-between gap-2 text-label text-secondary">
                  <span className="sr-only">{t('draw.inspector.dashOf', { name: strokeLabel(i) })}</span>
                  <Switch checked={s.dash.length > 0}
                    aria-label={t('draw.inspector.dashOf', { name: strokeLabel(i) })}
                    onCheckedChange={on => editAll(n => ({ strokes: n.strokes.map((x, j) => (j === i ? { ...x, dash: on ? [x.width * 4, x.width * 3] : [] } : x)) }), t('draw.action.stroke'))} />
                </label>
              </Row>
            </div>
          ))}
        </Section>
      )}
    </>
  )
}

function TextSection({ editor, node }: { editor: DrawingEditor; node: TextNode }) {
  const { t } = useTranslation()
  const set = (props: Partial<TextNode>, merge?: string) => editor.commit([{ type: 'set', id: node.id, props }], t('draw.action.text'), merge)
  const listId = React.useId()
  const [family, setFamily] = React.useState(node.fontFamily)
  React.useEffect(() => setFamily(node.fontFamily), [node.fontFamily])
  return (
    <Section title={t('draw.inspector.text')} actions={<StylePicker editor={editor} nodes={[node]} slot="text" />}>
      <Row label={t('draw.inspector.font')}>
        <Bindable editor={editor} nodes={[node]} path="fontFamily" label={t('draw.inspector.font')}>
        <Input aria-label={t('draw.inspector.font')} list={listId} value={family} onChange={e => setFamily(e.target.value)}
          onBlur={() => family.trim() && family !== node.fontFamily && set({ fontFamily: family.trim().slice(0, 200) })}
          onKeyDown={e => { if (e.key === 'Enter' && family.trim()) set({ fontFamily: family.trim().slice(0, 200) }) }}
          className="h-control text-label-sm" />
        </Bindable>
        <datalist id={listId}>{FONTS.map(f => <option key={f} value={f} />)}</datalist>
      </Row>
      <Row>
        <Bindable editor={editor} nodes={[node]} path="fontSize" label={t('draw.inspector.fontSize')}>
          <NumberField label={t('draw.inspector.fontSize')} short="Aa" min={1} max={1000} value={node.fontSize} onCommit={(v, m) => set({ fontSize: v }, m)} />
        </Bindable>
        <select aria-label={t('draw.inspector.weight')} value={node.fontWeight} onChange={e => set({ fontWeight: Number(e.target.value) })}
          className="h-control rounded-md border border-control bg-background px-2 text-label-sm outline-none focus-visible:ring-2 focus-visible:ring-focus">
          {WEIGHTS.map(w => <option key={w} value={w}>{t(`draw.weight.${w}`)}</option>)}
        </select>
      </Row>
      <Row>
        <NumberField label={t('draw.inspector.lineHeight')} short="↕" min={0.5} max={5} step={0.05} value={node.lineHeight} onCommit={(v, m) => set({ lineHeight: v }, m)} />
        <NumberField label={t('draw.inspector.letterSpacing')} short="↔" min={-50} max={200} step={0.1} value={node.letterSpacing} onCommit={(v, m) => set({ letterSpacing: v }, m)} />
      </Row>
      <div role="radiogroup" aria-label={t('draw.inspector.align')} className="flex gap-1">
        {(['left', 'center', 'right'] as const).map(a => (
          <Button key={a} type="button" role="radio" aria-checked={node.align === a} variant={node.align === a ? 'secondary' : 'ghost'} size="sm"
            onClick={() => set({ align: a })} className="flex-1">
            {t(`draw.textAlign.${a}`)}
          </Button>
        ))}
      </div>
      <Row label={t('draw.inspector.sizing')}>
        <select aria-label={t('draw.inspector.sizing')} value={node.sizing} onChange={e => set({ sizing: e.target.value as TextNode['sizing'] })}
          className="h-control rounded-md border border-control bg-background px-2 text-label-sm outline-none focus-visible:ring-2 focus-visible:ring-focus">
          <option value="auto-width">{t('draw.sizing.autoWidth')}</option>
          <option value="auto-height">{t('draw.sizing.autoHeight')}</option>
          <option value="fixed">{t('draw.sizing.fixed')}</option>
        </select>
      </Row>
      <Row label={t('draw.inspector.style')}>
        <label className="flex items-center gap-2 text-label text-secondary">
          <Switch checked={node.italic} onCheckedChange={v => set({ italic: v })} aria-label={t('draw.inspector.italic')} />
          {t('draw.inspector.italic')}
        </label>
      </Row>
      <Row label={t('draw.inspector.textCase')}>
        <select aria-label={t('draw.inspector.textCase')} value={node.textCase ?? 'none'}
          onChange={e => set({ textCase: e.target.value === 'none' ? undefined : e.target.value as TextCase })}
          className="h-control min-w-0 rounded-md border border-control bg-background px-2 text-label-sm outline-none focus-visible:ring-2 focus-visible:ring-focus">
          <option value="none">{t('draw.textCase.none')}</option>
          <option value="upper">{t('draw.textCase.upper')}</option>
          <option value="lower">{t('draw.textCase.lower')}</option>
          <option value="title">{t('draw.textCase.title')}</option>
          <option value="small-caps">{t('draw.textCase.smallCaps')}</option>
        </select>
      </Row>
      <Row label={t('draw.inspector.decoration')}>
        {/* Each button shows a sample of what it does; its name says it in words */}
        <div role="radiogroup" aria-label={t('draw.inspector.decoration')} className="flex gap-1">
          {([['none', 'none'], ['underline', 'underline'], ['strike', 'line-through']] as const).map(([d, css]) => {
            const on = (node.decoration ?? 'none') === d
            const name = t(`draw.decoration.${d}`)
            return (
              <Button key={d} type="button" role="radio" aria-checked={on} aria-label={name} title={name}
                variant={on ? 'secondary' : 'ghost'} size="sm" className="flex-1"
                onClick={() => set({ decoration: d === 'none' ? undefined : d })}>
                <span aria-hidden style={{ textDecoration: css }}>Aa</span>
              </Button>
            )
          })}
        </div>
      </Row>
      {node.sizing === 'fixed' && (
        <div role="radiogroup" aria-label={t('draw.inspector.verticalAlign')} className="flex gap-1">
          {VERTICAL_ALIGNS.map(v => {
            const on = (node.verticalAlign ?? 'top') === v
            return (
              <Button key={v} type="button" role="radio" aria-checked={on} variant={on ? 'secondary' : 'ghost'} size="sm" className="flex-1"
                onClick={() => set({ verticalAlign: v === 'top' ? undefined : v })}>
                {t(`draw.verticalAlign.${v}`)}
              </Button>
            )
          })}
        </div>
      )}
      {isLargeText(node) && <p className="text-caption text-tertiary">{t('draw.inspector.largeText')}</p>}
    </Section>
  )
}

function A11ySection({ editor, node }: { editor: DrawingEditor; node: DrawNode }) {
  const { t } = useTranslation()
  const [label, setLabel] = React.useState(node.a11y.label ?? '')
  const [desc, setDesc] = React.useState(node.a11y.description ?? '')
  React.useEffect(() => { setLabel(node.a11y.label ?? ''); setDesc(node.a11y.description ?? '') }, [node.a11y])
  const save = (next: Partial<DrawNode['a11y']>) => {
    const a11y = { ...node.a11y, ...next }
    for (const k of ['label', 'description'] as const) if (!a11y[k]?.trim()) delete a11y[k]
    if (!a11y.decorative) delete a11y.decorative
    editor.commit([{ type: 'set', id: node.id, props: { a11y } }], t('draw.action.a11y'))
  }
  const labelId = React.useId()
  const descId = React.useId()
  const decorative = !!node.a11y.decorative
  return (
    <Section title={t('draw.inspector.accessibility')}>
      <label className="flex items-center justify-between gap-2 text-label text-secondary">
        {t('draw.inspector.decorative')}
        <Switch checked={decorative} onCheckedChange={v => save({ decorative: v })} />
      </label>
      {!decorative && (
        <>
          <div className="flex flex-col gap-1">
            <label htmlFor={labelId} className="text-label text-secondary">{t('draw.inspector.a11yLabel')}</label>
            <Input id={labelId} value={label} maxLength={2000} onChange={e => setLabel(e.target.value)}
              onBlur={() => label !== (node.a11y.label ?? '') && save({ label })}
              onKeyDown={e => { if (e.key === 'Enter') save({ label }) }}
              placeholder={t('draw.inspector.a11yLabelHint')} className="h-control text-label-sm" />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={descId} className="text-label text-secondary">{t('draw.inspector.a11yDescription')}</label>
            <Textarea id={descId} value={desc} maxLength={2000} rows={2} onChange={e => setDesc(e.target.value)}
              onBlur={() => desc !== (node.a11y.description ?? '') && save({ description: desc })}
              className="text-label-sm" />
          </div>
        </>
      )}
      <p className="text-caption text-tertiary">{decorative ? t('draw.inspector.decorativeHint') : t('draw.inspector.a11yHint')}</p>
    </Section>
  )
}

function NothingSelected({ editor }: { editor: DrawingEditor }) {
  const { t } = useTranslation()
  const { doc, pageId, commit, select } = editor
  const page = getPage(doc, pageId)!
  const issues = React.useMemo(() => checkDrawing(doc), [doc])
  const onPage = issues.filter(i => {
    let n = getNode(doc, i.id)
    while (n && !getPage(doc, n.parent)) n = getNode(doc, n.parent)
    return n?.parent === pageId
  })
  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto">
      <ModesSection editor={editor} targetId={page.id} inherited={false} />
      <Section title={t('draw.inspector.page')}>
        {/* Full width: beside an 88px label the hex field was too narrow to show a whole colour */}
        <div className="flex flex-col gap-1">
          <span className="text-label text-secondary">{t('draw.inspector.background')}</span>
          <ColorField
            label={t('draw.inspector.background')}
            paint={{ type: 'solid', color: page.background, opacity: 1 }}
            onChange={p => commit([{ type: 'page.set', id: page.id, props: { background: p.color } }], t('draw.action.background'))}
          />
        </div>
      </Section>
      <Section title={t('draw.checks.title')}>
        {onPage.length === 0 ? (
          <p className="flex items-center gap-1.5 text-caption text-secondary"><Glyph name="check-circle" className="size-3.5" />{t('draw.checks.none')}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {onPage.map((issue, i) => (
              <li key={i} className="flex flex-col gap-1 rounded-md bg-raised p-2 shadow-elev-1">
                <p className="flex items-start gap-1.5 text-caption">
                  <Glyph name="warning" className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    <span className="font-medium">{t('draw.checks.criterion', { criterion: issue.criterion })}</span>{' '}
                    {issue.criterion === '1.4.3'
                      ? t('draw.checks.contrast', { name: getNode(doc, issue.id)?.name ?? '', ratio: issue.ratio, required: issue.required })
                      : t('draw.checks.label', { name: getNode(doc, issue.id)?.name ?? '' })}
                  </span>
                </p>
                <Button type="button" size="sm" variant="ghost" className="self-start" onClick={() => select([issue.id])}>
                  {t('draw.checks.select', { name: getNode(doc, issue.id)?.name ?? '' })}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <p className="px-4 py-3 text-caption text-tertiary">{t('draw.inspector.nothingSelected')}</p>
    </div>
  )
}
