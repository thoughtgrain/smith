/**
 * Constraints and size limits in the inspector (docs/draw/figma-parity.md, round 2).
 *
 * Constraints show for a layer placed freely in a frame: two selects, the
 * accessible control, beside a small picture of the frame that shows which
 * sides the layer is pinned to. Limits are four optional numbers under the
 * frame's size; an empty field means no limit.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import {
  clampTo, constraintsOf, getNode, hasLimits, inFlow, H_CONSTRAINTS, V_CONSTRAINTS,
  type Constraints, type DrawNode, type HConstraint, type SizeLimits, type VConstraint,
} from '@craft-agent/draw'
import { Button } from '@/components/ui/button'
import type { DrawingEditor } from './useDrawingEditor'
import { NumberField, Row, Section, sizeOps } from './DrawInspector'

const H_KEYS: Record<HConstraint, string> = { left: 'left', right: 'right', 'left-right': 'leftRight', center: 'center', scale: 'scale' }
const V_KEYS: Record<VConstraint, string> = { top: 'top', bottom: 'bottom', 'top-bottom': 'topBottom', center: 'center', scale: 'scale' }

/** Whether a layer's constraints do anything: it's in a frame and not placed by auto layout */
export function takesConstraints(doc: DrawingEditor['doc'], node: DrawNode): boolean {
  const parent = getNode(doc, node.parent)
  return parent?.type === 'frame' && !(parent.layout && inFlow(parent, node))
}

export function ConstraintsSection({ editor, node }: { editor: DrawingEditor; node: DrawNode }) {
  const { t } = useTranslation()
  const c = constraintsOf(node)
  const set = (next: Constraints) => editor.commit(
    [{ type: 'set', id: node.id, props: { constraints: next.h === 'left' && next.v === 'top' ? undefined : next } }],
    t('draw.action.constraints'),
  )
  const select = 'h-control w-full min-w-0 rounded-md border border-control bg-background px-2 text-label-sm outline-none focus-visible:ring-2 focus-visible:ring-focus'
  return (
    <Section title={t('draw.inspector.constraints')}>
      <div className="grid grid-cols-[56px_minmax(0,1fr)] items-center gap-3">
        <PinPicture c={c} />
        <div className="flex min-w-0 flex-col gap-2">
          <select aria-label={t('draw.inspector.constraintH')} value={c.h} onChange={e => set({ ...c, h: e.target.value as HConstraint })} className={select}>
            {H_CONSTRAINTS.map(k => <option key={k} value={k}>{t(`draw.constraint.${H_KEYS[k]}`)}</option>)}
          </select>
          <select aria-label={t('draw.inspector.constraintV')} value={c.v} onChange={e => set({ ...c, v: e.target.value as VConstraint })} className={select}>
            {V_CONSTRAINTS.map(k => <option key={k} value={k}>{t(`draw.constraint.${V_KEYS[k]}`)}</option>)}
          </select>
        </div>
      </div>
      <p className="text-caption text-tertiary">{t('draw.constraint.hint')}</p>
    </Section>
  )
}

/**
 * The frame as a square, the layer as a box in it, and a line from each side it's pinned to.
 * Scale draws dashed lines on every side. It repeats what the selects say, so it's hidden from
 * screen readers; the pinned lines use the accent, and are drawn or missing, so colour isn't the
 * only difference.
 */
function PinPicture({ c }: { c: Constraints }) {
  const on = (side: 'l' | 'r' | 't' | 'b') => {
    const h = side === 'l' || side === 'r'
    const kind = h ? c.h : c.v
    if (kind === 'scale') return 'scale'
    if (kind === 'left-right' || kind === 'top-bottom') return 'pin'
    if (kind === 'center') return 'none'
    return (side === 'l' && kind === 'left') || (side === 'r' && kind === 'right') || (side === 't' && kind === 'top') || (side === 'b' && kind === 'bottom') ? 'pin' : 'none'
  }
  const line = (side: 'l' | 'r' | 't' | 'b', x1: number, y1: number, x2: number, y2: number) => {
    const state = on(side)
    if (state === 'none') return null
    return <line key={side} x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--focus-ring)" strokeWidth={2} strokeDasharray={state === 'scale' ? '2 2' : undefined} />
  }
  return (
    <svg aria-hidden="true" viewBox="0 0 56 56" className="size-14 text-tertiary">
      <rect x={1} y={1} width={54} height={54} rx={4} fill="none" stroke="currentColor" />
      <rect x={20} y={20} width={16} height={16} rx={2} fill="none" stroke="currentColor" />
      {c.h === 'center' && <line x1={28} y1={14} x2={28} y2={42} stroke="var(--focus-ring)" strokeWidth={2} />}
      {c.v === 'center' && <line x1={14} y1={28} x2={42} y2={28} stroke="var(--focus-ring)" strokeWidth={2} />}
      {line('l', 5, 28, 18, 28)}
      {line('r', 38, 28, 51, 28)}
      {line('t', 28, 5, 28, 18)}
      {line('b', 28, 38, 28, 51)}
    </svg>
  )
}

const LIMIT_KEYS = ['minWidth', 'maxWidth', 'minHeight', 'maxHeight'] as const

/** Min and max width and height, behind a disclosure under the size fields */
export function LimitsFields({ editor, node }: { editor: DrawingEditor; node: DrawNode }) {
  const { t } = useTranslation()
  const [open, setOpen] = React.useState(hasLimits(node.limits))
  React.useEffect(() => { if (hasLimits(node.limits)) setOpen(true) }, [node.id, node.limits])
  const panelId = React.useId()
  const save = (key: (typeof LIMIT_KEYS)[number], value: number | undefined) => {
    const limits: SizeLimits = { ...node.limits }
    if (value === undefined) delete limits[key]
    else limits[key] = value
    // A minimum above its maximum moves the other one with it
    if (key === 'minWidth' && value !== undefined && limits.maxWidth !== undefined && limits.maxWidth < value) limits.maxWidth = value
    if (key === 'maxWidth' && value !== undefined && limits.minWidth !== undefined && limits.minWidth > value) limits.minWidth = value
    if (key === 'minHeight' && value !== undefined && limits.maxHeight !== undefined && limits.maxHeight < value) limits.maxHeight = value
    if (key === 'maxHeight' && value !== undefined && limits.minHeight !== undefined && limits.minHeight > value) limits.minHeight = value
    const next = hasLimits(limits) ? limits : undefined
    // The layer itself moves inside its new limits, scaling content the way typing a size would
    const w = clampTo(next, 'width', node.width)
    const h = clampTo(next, 'height', node.height)
    const resize = w !== node.width || h !== node.height ? sizeOps(editor.doc, node, w, h) : []
    editor.commit([{ type: 'set', id: node.id, props: { limits: next } }, ...resize], t('draw.action.limits'))
  }
  return (
    <>
      <Button type="button" variant="ghost" size="sm" aria-expanded={open} aria-controls={panelId}
        onClick={() => setOpen(o => !o)} className="justify-start px-1 text-label-sm text-secondary">
        <span aria-hidden className="mr-1 inline-block w-3">{open ? '−' : '+'}</span>
        {t('draw.inspector.limits')}
      </Button>
      {open && (
        <div id={panelId} className="flex flex-col gap-2">
          <Row>
            {LIMIT_KEYS.slice(0, 2).map(k => (
              <NumberField key={k} label={t(`draw.inspector.${k}`)} short={k === 'minWidth' ? 'W≥' : 'W≤'} min={1} max={100_000}
                value={node.limits?.[k] ?? null} placeholder={t('draw.inspector.noLimit')}
                onCommit={v => save(k, v)} onClear={() => save(k, undefined)} />
            ))}
          </Row>
          <Row>
            {LIMIT_KEYS.slice(2).map(k => (
              <NumberField key={k} label={t(`draw.inspector.${k}`)} short={k === 'minHeight' ? 'H≥' : 'H≤'} min={1} max={100_000}
                value={node.limits?.[k] ?? null} placeholder={t('draw.inspector.noLimit')}
                onCommit={v => save(k, v)} onClear={() => save(k, undefined)} />
            ))}
          </Row>
          <p className="text-caption text-tertiary">{t('draw.inspector.limitsHint')}</p>
        </div>
      )}
    </>
  )
}
