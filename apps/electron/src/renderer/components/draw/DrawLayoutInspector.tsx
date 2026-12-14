/**
 * The inspector's layout sections: a frame's auto layout, a layer's sizing inside one, and the
 * HTML element a frame or text becomes in an export. Every control is a labelled field or a radio
 * group, so none of it needs a pointer.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { autoLayoutFor, FRAME_TAGS, getNode, TEXT_TAGS, type AutoLayout, type DrawNode, type FrameNode, type Sizing, type TextNode } from '@craft-agent/draw'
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
            {(['row', 'column'] as const).map(d => (
              <Button key={d} type="button" role="radio" aria-checked={L.direction === d} size="sm" variant={L.direction === d ? 'secondary' : 'ghost'} className="flex-1"
                onClick={() => set({ direction: d, wrap: d === 'row' ? L.wrap : false })}>
                {t(`draw.layout.${d}`)}
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-[88px_1fr] items-center gap-2">
            <span className="text-label text-secondary">{t('draw.layout.gap')}</span>
            <Bindable editor={editor} nodes={[frame]} path="layout.gap" label={t('draw.layout.gap')}>
              <NumberField label={t('draw.layout.gap')} min={-1000} max={1000} value={L.gap} onCommit={(v, m) => set({ gap: v }, m)} />
            </Bindable>
          </div>
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-label text-secondary">{t('draw.layout.padding')}</legend>
            <div className="grid grid-cols-4 gap-1">
              {(['top', 'right', 'bottom', 'left'] as const).map((side, i) => (
                <NumberField key={side} label={t(`draw.layout.pad.${side}`)} short={t(`draw.layout.padShort.${side}`)} min={0} max={1000} value={L.padding[i]!}
                  onCommit={(v, m) => set({ padding: L.padding.map((p, j) => (j === i ? v : p)) as AutoLayout['padding'] }, m)} />
              ))}
            </div>
          </fieldset>
          <Labelled label={t('draw.layout.justify')}>
            {id => (
              <select id={id} className={SELECT} value={L.justify} onChange={e => set({ justify: e.target.value as AutoLayout['justify'] })}>
                {(['start', 'center', 'end', 'space-between'] as const).map(j => <option key={j} value={j}>{t(`draw.layout.justifyOption.${j}`)}</option>)}
              </select>
            )}
          </Labelled>
          <Labelled label={t('draw.layout.align')}>
            {id => (
              <select id={id} className={SELECT} value={L.align} onChange={e => set({ align: e.target.value as AutoLayout['align'] })}>
                {(['start', 'center', 'end'] as const).map(a => <option key={a} value={a}>{t(`draw.layout.alignOption.${a}`)}</option>)}
              </select>
            )}
          </Labelled>
          {L.direction === 'row' && (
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
