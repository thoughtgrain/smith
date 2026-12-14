/**
 * The inspector's layout sections: a frame's auto layout, a layer's sizing inside one, and the
 * HTML element a frame or text becomes in an export. Every control is a labelled field or a radio
 * group, so none of it needs a pointer.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { autoLayoutFor, FRAME_TAGS, getNode, TEXT_TAGS, type AutoLayout, type DrawNode, type FrameNode, type GridCell, type GridTrack, type Sizing, type TextNode } from '@craft-agent/draw'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import type { DrawingEditor } from './useDrawingEditor'
import { Bindable } from './DrawTokens'
import { NumberField } from './DrawInspector'

function Section({ title, children, actions }: { title: string; children: React.ReactNode; actions?: React.ReactNode }) {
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

const SELECT = 'h-control min-w-0 rounded-md border border-control bg-background px-2 text-label-sm outline-none focus-visible:ring-2 focus-visible:ring-focus'

function Labelled({ label, children }: { label: string; children: (id: string) => React.ReactNode }) {
  const id = React.useId()
  return (
    <div className="grid grid-cols-[88px_1fr] items-center gap-2">
      <label htmlFor={id} className="text-label text-secondary">{label}</label>
      {children(id)}
    </div>
  )
}

export function AutoLayoutSection({ editor, frame }: { editor: DrawingEditor; frame: FrameNode }) {
  const { t } = useTranslation()
  const L = frame.layout
  const set = (patch: Partial<AutoLayout>, merge?: string) =>
    L && editor.commit([{ type: 'set', id: frame.id, props: { layout: { ...L, ...patch } } }], t('draw.action.autoLayout'), merge)
  const toggle = (on: boolean) => {
    if (on) editor.commit(autoLayoutFor(editor.doc, frame.id), t('draw.action.autoLayout'))
    else editor.commit([{ type: 'set', id: frame.id, props: { layout: undefined } }], t('draw.action.autoLayout'))
    editor.announce(t(on ? 'draw.editor.autoLayoutOn' : 'draw.editor.autoLayoutOff', { name: frame.name }))
  }
  return (
    <Section
      title={t('draw.layout.title')}
      actions={<Switch checked={!!L} onCheckedChange={toggle} aria-label={t('draw.layout.toggle')} title={`${t('draw.layout.toggle')} (Shift-A)`} />}
    >
      {!L ? (
        <p className="text-caption text-tertiary">{t('draw.layout.off')}</p>
      ) : (
        <>
          <div role="radiogroup" aria-label={t('draw.layout.direction')} className="flex gap-1">
            {(['row', 'column', 'grid'] as const).map(d => {
              const on = d === 'grid' ? !!L.grid : !L.grid && L.direction === d
              return (
                <Button key={d} type="button" role="radio" aria-checked={on} size="sm" variant={on ? 'secondary' : 'ghost'} className="flex-1"
                  onClick={() => {
                    if (d === 'grid') {
                      // Two equal columns to start, rows that hug, the flex gap carried over both ways
                      if (!L.grid) set({ wrap: false, grid: { columns: ['fill', 'fill'], rows: ['hug'], columnGap: Math.max(0, L.gap), rowGap: Math.max(0, L.gap) } })
                    } else {
                      set({ direction: d, wrap: d === 'row' ? L.wrap : false, grid: undefined })
                    }
                  }}>
                  {t(d === 'grid' ? 'draw.layout.gridMode' : `draw.layout.${d}`)}
                </Button>
              )
            })}
          </div>
          {L.grid ? <GridFields editor={editor} frame={frame} layout={L} set={set} /> : (
          <div className="grid grid-cols-[88px_1fr] items-center gap-2">
            <span className="text-label text-secondary">{t('draw.layout.gap')}</span>
            <Bindable editor={editor} nodes={[frame]} path="layout.gap" label={t('draw.layout.gap')}>
              <NumberField label={t('draw.layout.gap')} min={-1000} max={1000} value={L.gap} onCommit={(v, m) => set({ gap: v }, m)} />
            </Bindable>
          </div>
          )}
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-label text-secondary">{t('draw.layout.padding')}</legend>
            <div className="grid grid-cols-4 gap-1">
              {(['top', 'right', 'bottom', 'left'] as const).map((side, i) => (
                <NumberField key={side} label={t(`draw.layout.pad.${side}`)} short={t(`draw.layout.padShort.${side}`)} min={0} max={1000} value={L.padding[i]!}
                  onCommit={(v, m) => set({ padding: L.padding.map((p, j) => (j === i ? v : p)) as AutoLayout['padding'] }, m)} />
              ))}
            </div>
          </fieldset>
          <Labelled label={t(L.grid ? 'draw.layout.cellH' : 'draw.layout.justify')}>
            {id => (
              <select id={id} className={SELECT} value={L.justify} onChange={e => set({ justify: e.target.value as AutoLayout['justify'] })}>
                {(L.grid ? (['start', 'center', 'end'] as const) : (['start', 'center', 'end', 'space-between'] as const)).map(j => <option key={j} value={j}>{t(`draw.layout.justifyOption.${j}`)}</option>)}
              </select>
            )}
          </Labelled>
          <Labelled label={t(L.grid ? 'draw.layout.cellV' : 'draw.layout.align')}>
            {id => (
              <select id={id} className={SELECT} value={L.align} onChange={e => set({ align: e.target.value as AutoLayout['align'] })}>
                {(['start', 'center', 'end'] as const).map(a => <option key={a} value={a}>{t(`draw.layout.alignOption.${a}`)}</option>)}
              </select>
            )}
          </Labelled>
          {L.direction === 'row' && !L.grid && (
            <label className="flex items-center justify-between gap-2 text-label text-secondary">
              {t('draw.layout.wrap')}
              <Switch checked={L.wrap} onCheckedChange={v => set({ wrap: v })} />
            </label>
          )}
        </>
      )}
    </Section>
  )
}

type TrackKind = 'fill' | 'hug' | 'fixed'
const trackKind = (t: GridTrack): TrackKind => (typeof t === 'number' ? 'fixed' : t)

/**
 * A grid's columns and rows: how many, and one size for all of them (fill, hug or a fixed width).
 * Tracks a chat sized one by one show as mixed until a size is picked here.
 */
function GridFields({ frame, layout, set }: { editor: DrawingEditor; frame: FrameNode; layout: AutoLayout; set: (patch: Partial<AutoLayout>, merge?: string) => void }) {
  const { t } = useTranslation()
  const G = layout.grid!
  const axis = (key: 'columns' | 'rows') => {
    const tracks = G[key]
    const kinds = new Set(tracks.map(trackKind))
    const sizes = new Set(tracks.map(tr => (typeof tr === 'number' ? tr : -1)))
    const kind: TrackKind | 'mixed' = kinds.size === 1 && sizes.size === 1 ? trackKind(tracks[0]!) : 'mixed'
    const fixed = typeof tracks[0] === 'number' ? tracks[0] : 100
    const setTracks = (next: GridTrack[], m?: string) => set({ grid: { ...G, [key]: next } }, m)
    const label = t(`draw.layout.grid.${key}`)
    return (
      <fieldset key={key} className="flex flex-col gap-1">
        <legend className="mb-1 text-label text-secondary">{label}</legend>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-1">
          <NumberField label={t('draw.layout.grid.count', { name: label })} short="#" min={1} max={64} value={tracks.length}
            onCommit={(v, m) => {
              const n = Math.max(1, Math.min(64, Math.round(v)))
              const last = tracks[tracks.length - 1]!
              setTracks(n <= tracks.length ? tracks.slice(0, n) : [...tracks, ...Array.from({ length: n - tracks.length }, () => last)], m)
            }} />
          <select aria-label={t('draw.layout.grid.size', { name: label })} className={SELECT} value={kind}
            onChange={e => {
              const k = e.target.value as TrackKind
              setTracks(tracks.map(() => (k === 'fixed' ? fixed : k)))
            }}>
            {kind === 'mixed' && <option value="mixed" disabled>{t('draw.layout.grid.mixed')}</option>}
            <option value="fill">{t('draw.layout.grid.fill')}</option>
            <option value="hug">{t('draw.layout.grid.hug')}</option>
            <option value="fixed">{t('draw.layout.grid.fixed')}</option>
          </select>
        </div>
        {kind === 'fixed' && (
          <NumberField label={t('draw.layout.grid.trackSize', { name: label })} short="px" min={1} max={10_000} value={fixed}
            onCommit={(v, m) => setTracks(tracks.map(() => v), m)} />
        )}
      </fieldset>
    )
  }
  return (
    <>
      {axis('columns')}
      {axis('rows')}
      <div className="grid grid-cols-2 gap-1">
        <NumberField label={t('draw.layout.grid.columnGap')} short="↔" min={0} max={1000} value={G.columnGap} onCommit={(v, m) => set({ grid: { ...G, columnGap: v } }, m)} />
        <NumberField label={t('draw.layout.grid.rowGap')} short="↕" min={0} max={1000} value={G.rowGap} onCommit={(v, m) => set({ grid: { ...G, rowGap: v } }, m)} />
      </div>
    </>
  )
}

/** A grid child's cell: column, row and spans, or back to reading order */
function CellFields({ editor, node, grid }: { editor: DrawingEditor; node: DrawNode; grid: NonNullable<AutoLayout['grid']> }) {
  const { t } = useTranslation()
  const cell = node.gridCell
  const save = (next: GridCell | undefined, m?: string) => editor.commit([{ type: 'set', id: node.id, props: { gridCell: next } }], t('draw.action.gridCell'), m)
  const base: GridCell = cell ?? { column: 1, row: 1, columnSpan: 1, rowSpan: 1 }
  const field = (k: keyof GridCell, short: string, max: number) => (
    <NumberField key={k} label={t(`draw.layout.cell.${k}`)} short={short} min={1} max={max} value={cell ? cell[k] : null}
      placeholder={t('draw.layout.cell.auto')}
      onCommit={(v, m) => save({ ...base, [k]: Math.round(v) }, m)} />
  )
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 flex w-full items-center justify-between text-label text-secondary">
        {t('draw.layout.cell.title')}
        {cell && (
          <Button type="button" size="sm" variant="ghost" className="h-6 px-1.5 text-label-sm" onClick={() => save(undefined)}>
            {t('draw.layout.cell.clear')}
          </Button>
        )}
      </legend>
      <div className="grid grid-cols-2 gap-1">
        {field('column', 'C', grid.columns.length)}
        {field('row', 'R', 1000)}
        {field('columnSpan', 'C↔', grid.columns.length)}
        {field('rowSpan', 'R↕', 1000)}
      </div>
      {!cell && <p className="text-caption text-tertiary">{t('draw.layout.cell.autoHint')}</p>}
    </fieldset>
  )
}

export function SizingSection({ editor, node }: { editor: DrawingEditor; node: DrawNode }) {
  const { t } = useTranslation()
  const parent = getNode(editor.doc, node.parent)
  const parentFlows = parent?.type === 'frame' && !!parent.layout
  const ownLayout = node.type === 'frame' && !!node.layout
  if (!parentFlows && !ownLayout) return null
  const sizing = node.layoutSizing ?? { h: 'fixed' as Sizing, v: 'fixed' as Sizing }
  const canHug = ownLayout || node.type === 'text'
  const options: Sizing[] = ['fixed', ...(canHug ? (['hug'] as const) : []), ...(parentFlows && !node.layoutAbsolute ? (['fill'] as const) : [])]
  const set = (axis: 'h' | 'v', value: Sizing) => {
    const props: Record<string, unknown> = { layoutSizing: { ...sizing, [axis]: value } }
    // A text's own sizing follows: hugging its width is auto width, filling it wraps
    if (node.type === 'text') {
      const h = axis === 'h' ? value : sizing.h
      const v = axis === 'v' ? value : sizing.v
      props.sizing = h === 'hug' ? 'auto-width' : v === 'hug' ? 'auto-height' : 'fixed'
    }
    editor.commit([{ type: 'set', id: node.id, props }], t('draw.action.sizing'))
  }
  return (
    <Section title={t('draw.sizingLayout.title')}>
      {(['h', 'v'] as const).map(axis => (
        <Labelled key={axis} label={t(`draw.sizingLayout.${axis}`)}>
          {id => (
            <select id={id} className={SELECT} value={options.includes(sizing[axis]) ? sizing[axis] : 'fixed'} onChange={e => set(axis, e.target.value as Sizing)}>
              {options.map(o => <option key={o} value={o}>{t(`draw.sizingLayout.${o}`)}</option>)}
            </select>
          )}
        </Labelled>
      ))}
      {parentFlows && parent.type === 'frame' && parent.layout?.grid && !node.layoutAbsolute && <CellFields editor={editor} node={node} grid={parent.layout.grid} />}
      {parentFlows && (
        <label className="flex items-center justify-between gap-2 text-label text-secondary">
          {t('draw.sizingLayout.absolute')}
          <Switch checked={!!node.layoutAbsolute} onCheckedChange={v => editor.commit([{ type: 'set', id: node.id, props: { layoutAbsolute: v || undefined } }], t('draw.action.sizing'))} />
        </label>
      )}
    </Section>
  )
}

export function ElementSection({ editor, node }: { editor: DrawingEditor; node: FrameNode | TextNode }) {
  const { t } = useTranslation()
  const tags = node.type === 'frame' ? FRAME_TAGS : TEXT_TAGS
  const current = node.tag ?? (node.type === 'frame' ? 'div' : 'p')
  const [href, setHref] = React.useState(node.href ?? '')
  React.useEffect(() => setHref(node.href ?? ''), [node.href])
  const saveHref = () => {
    const v = href.trim()
    if (v && /^[a-z][a-z0-9+.-]*:/i.test(v) && !/^(https?|mailto|tel):/i.test(v)) {
      editor.announce(t('draw.element.badLink'))
      setHref(node.href ?? '')
      return
    }
    if (v !== (node.href ?? '')) editor.commit([{ type: 'set', id: node.id, props: { href: v || undefined } }], t('draw.action.element'))
  }
  return (
    <Section title={t('draw.element.title')}>
      <Labelled label={t('draw.element.tag')}>
        {id => (
          <select id={id} className={SELECT} value={current}
            onChange={e => editor.commit([{ type: 'set', id: node.id, props: { tag: e.target.value } }], t('draw.action.element'))}>
            {tags.map(tag => <option key={tag} value={tag}>{`<${tag}>`} {t(`draw.element.tags.${tag}`)}</option>)}
          </select>
        )}
      </Labelled>
      {current === 'a' && (
        <Labelled label={t('draw.element.href')}>
          {id => <Input id={id} value={href} onChange={e => setHref(e.target.value)} onBlur={saveHref} onKeyDown={e => { if (e.key === 'Enter') saveHref() }} placeholder="https://" className="h-control text-label-sm" />}
        </Labelled>
      )}
      <p className="text-caption text-tertiary">{t('draw.element.hint')}</p>
    </Section>
  )
}
