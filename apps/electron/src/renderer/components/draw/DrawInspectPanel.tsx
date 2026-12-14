/**
 * Dev Mode's right panel: what a developer needs to build the selected layer, read-only. The box
 * (size, position in its parent, padding and gap when it lays out its children), type, colours
 * and effects as values you can copy, the layer's own CSS, the whole subtree's HTML and CSS, the
 * accessibility notes that should carry into code, and export.
 *
 * Nothing here edits. Every value that's worth pasting has a copy button whose name says what it
 * copies, and copying is announced, so the panel works the same by keyboard and screen reader.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Glyph } from '@craft-agent/ui'
import {
  getNode, layerCss, paintCss, rgba, topmostOf,
  type DrawNode, type Paint, gridTemplate,
} from '@craft-agent/draw'
import { Button } from '@/components/ui/button'
import type { DrawingEditor } from './useDrawingEditor'
import { TYPE_GLYPH } from './DrawLayers'
import { DrawCodePanel } from './DrawCodePanel'
import { ExportSection } from './DrawActions'

const r2 = (n: number) => String(Math.round(n * 100) / 100)

/** Four sides the way CSS shortens them: one value, two, three, or all four */
function sides([t, r, b, l]: readonly [number, number, number, number]): string {
  const px = (v: number) => (v === 0 ? '0' : `${r2(v)}px`)
  if (t === r && r === b && b === l) return px(t)
  if (t === b && r === l) return `${px(t)} ${px(r)}`
  if (r === l) return `${px(t)} ${px(r)} ${px(b)}`
  return [t, r, b, l].map(px).join(' ')
}

function useCopy(editor: DrawingEditor) {
  const { t } = useTranslation()
  return React.useCallback(async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast(t('draw.code.copied', { what }))
      editor.announce(t('draw.code.copied', { what }))
    } catch {
      toast.error(t('draw.code.copyFailed'))
    }
  }, [editor, t])
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const id = React.useId()
  return (
    <section aria-labelledby={id} className="border-b border-subtle px-4 py-3">
      <h3 id={id} className="mb-2 text-label-sm font-semibold text-secondary">{title}</h3>
      {children}
    </section>
  )
}

/** A label and value row; the value is monospace and selectable, with an optional copy button */
function Value({ label, value, copy, copyLabel }: { label: string; value: string; copy?: (text: string, what: string) => void; copyLabel?: string }) {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-7 items-center gap-2">
      <dt className="w-24 shrink-0 text-label text-secondary">{label}</dt>
      <dd className="min-w-0 flex-1 truncate font-mono text-label-sm tabular-nums select-text" title={value}>{value}</dd>
      {copy && (
        <Button type="button" variant="ghost" size="sm" className="size-6 shrink-0 p-0" aria-label={t('draw.code.copyWhat', { what: copyLabel ?? label })} title={t('draw.code.copy')}
          onClick={() => copy(value, copyLabel ?? label)}>
          <Glyph name="copy" className="size-3.5" />
        </Button>
      )}
    </div>
  )
}

/**
 * The box model as a diagram, the way Dev Mode draws it: padding around the content size. The
 * same numbers are in the list beside it, so the drawing is decoration for screen readers.
 */
function BoxDiagram({ node }: { node: DrawNode }) {
  const pad = node.type === 'frame' && node.layout ? node.layout.padding : null
  return (
    <div aria-hidden="true" className="mb-2 rounded-md border border-dashed border-subtle p-1.5 text-center font-mono text-caption tabular-nums text-secondary">
      {pad ? (
        <div className="rounded bg-fill-hover px-2 py-1">
          <div>{r2(pad[0])}</div>
          <div className="flex items-center justify-between gap-2">
            <span>{r2(pad[3])}</span>
            <span className="rounded border border-subtle bg-background px-2 py-1 text-primary">{r2(node.width - pad[1] - pad[3])} × {r2(node.height - pad[0] - pad[2])}</span>
            <span>{r2(pad[1])}</span>
          </div>
          <div>{r2(pad[2])}</div>
        </div>
      ) : (
        <span className="inline-block rounded border border-subtle bg-background px-2 py-1 text-primary">{r2(node.width)} × {r2(node.height)}</span>
      )}
    </div>
  )
}

/** One paint as a line of CSS and a swatch. Solid colours give hex and rgba; gradients their CSS. */
function PaintRow({ paint, label, node, copy }: { paint: Paint; label: string; node: DrawNode; copy: (text: string, what: string) => void }) {
  const { t } = useTranslation()
  const css = paint.type === 'solid'
    ? (paint.opacity < 1 ? rgba(paint.color, paint.opacity) : paint.color)
    : paintCss([paint], 'background', node.width, node.height).background ?? ''
  const swatch = paint.type === 'solid' ? rgba(paint.color, paint.opacity) : css
  return (
    <li className="flex items-center gap-2">
      <span aria-hidden="true" className="size-5 shrink-0 rounded border border-subtle" style={{ background: swatch }} />
      <span className="w-16 shrink-0 text-label text-secondary">{label}</span>
      <span className="min-w-0 flex-1 truncate font-mono text-label-sm select-text" title={css}>
        {paint.type === 'solid' ? css : t(`draw.paint.kind.${paint.type}`)}
      </span>
      <Button type="button" variant="ghost" size="sm" className="size-6 shrink-0 p-0" aria-label={t('draw.code.copyWhat', { what: label })} title={t('draw.code.copy')} onClick={() => copy(css, label)}>
        <Glyph name="copy" className="size-3.5" />
      </Button>
    </li>
  )
}

export function DrawInspectPanel({ editor }: { editor: DrawingEditor }) {
  const { t } = useTranslation()
  const copy = useCopy(editor)
  const { doc } = editor
  const ids = topmostOf(doc, editor.selection).filter(id => getNode(doc, id))
  const node = ids.length === 1 ? getNode(doc, ids[0]!) : undefined
  const own = React.useMemo(() => (node ? layerCss(doc, node.id) : null), [doc, node])

  if (!node) {
    return (
      <div className="px-4 py-3">
        <p className="text-label text-secondary">{ids.length > 1 ? t('draw.inspect.many', { count: ids.length }) : t('draw.inspect.nothing')}</p>
        <p className="mt-2 text-caption text-tertiary">{t('draw.inspect.hint')}</p>
      </div>
    )
  }

  const parent = getNode(doc, node.parent)
  const L = node.type === 'frame' ? node.layout : undefined
  const paints = node.type === 'text' ? node.fills.map((p, i) => ({ p, label: node.fills.length > 1 ? t('draw.inspect.textColorN', { n: i + 1 }) : t('draw.inspect.textColor') }))
    : node.fills.map((p, i) => ({ p, label: t('draw.inspector.fillN', { n: i + 1 }) }))
  const strokes = node.type === 'text' ? [] : node.strokes.filter(s => s.width > 0)

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-2 border-b border-subtle px-4 py-3">
        <Glyph name={TYPE_GLYPH[node.type]} className="size-4 shrink-0 text-tertiary" />
        <p className="min-w-0 flex-1 truncate text-label font-semibold">{node.name}</p>
        <span className="text-caption text-tertiary">{t(`draw.type.${node.type}`)}</span>
      </div>

      <Section title={t('draw.inspect.box')}>
        <BoxDiagram node={node} />
        <dl>
          <Value label={t('draw.inspector.width')} value={`${r2(node.width)}px`} copy={copy} />
          <Value label={t('draw.inspector.height')} value={`${r2(node.height)}px`} copy={copy} />
          <Value label={t('draw.inspect.left')} value={`${r2(node.x)}px`} />
          <Value label={t('draw.inspect.top')} value={`${r2(node.y)}px`} />
          {node.rotation ? <Value label={t('draw.inspector.rotation')} value={`${r2(node.rotation)}°`} /> : null}
          {(node.type === 'frame' || node.type === 'rect') && node.radius !== 0 && (
            <Value label={t('draw.inspector.radius')} value={Array.isArray(node.radius) ? sides(node.radius as [number, number, number, number]) : `${r2(node.radius)}px`} copy={copy} copyLabel={t('draw.inspector.radius')} />
          )}
          {node.opacity < 1 && <Value label={t('draw.inspector.opacity')} value={`${Math.round(node.opacity * 100)}%`} />}
          {parent && <Value label={t('draw.inspect.inside')} value={parent.name} />}
        </dl>
      </Section>

      {L && (
        <Section title={t('draw.inspect.layout')}>
          <dl>
            <Value label={t('draw.inspect.direction')} value={t(L.grid ? 'draw.layout.gridMode' : L.direction === 'row' ? 'draw.inspect.row' : 'draw.inspect.column')} />
            {L.grid ? (
              <>
                <Value label={t('draw.layout.grid.columns')} value={gridTemplate(L.grid.columns)} copy={copy} />
                <Value label={t('draw.layout.grid.rows')} value={gridTemplate(L.grid.rows)} copy={copy} />
                <Value label={t('draw.layout.grid.columnGap')} value={`${r2(L.grid.columnGap)}px`} copy={copy} />
                <Value label={t('draw.layout.grid.rowGap')} value={`${r2(L.grid.rowGap)}px`} copy={copy} />
              </>
            ) : <Value label={t('draw.inspect.gap')} value={`${r2(L.gap)}px`} copy={copy} />}
            <Value label={t('draw.inspect.padding')} value={sides(L.padding)} copy={copy} />
            <Value label={t('draw.inspect.justify')} value={L.justify} />
            <Value label={t('draw.inspect.align')} value={L.align} />
            {L.wrap && <Value label={t('draw.inspect.wrap')} value="wrap" />}
          </dl>
        </Section>
      )}

      {node.type === 'text' && (
        <Section title={t('draw.inspect.typography')}>
          <dl>
            <Value label={t('draw.inspector.font')} value={node.fontFamily} copy={copy} />
            <Value label={t('draw.inspector.weight')} value={String(node.fontWeight)} />
            <Value label={t('draw.inspector.fontSize')} value={`${r2(node.fontSize)}px · ${r2(node.fontSize / 16)}rem`} copy={copy} />
            <Value label={t('draw.inspector.lineHeight')} value={`${r2(node.lineHeight)} · ${r2(node.fontSize * node.lineHeight)}px`} />
            {node.letterSpacing !== 0 && <Value label={t('draw.inspector.letterSpacing')} value={`${r2(node.letterSpacing)}px`} />}
            <Value label={t('draw.inspector.align')} value={node.align} />
          </dl>
          <div className="mt-2 flex items-start gap-2">
            <p className="min-w-0 flex-1 whitespace-pre-wrap rounded-md bg-sunken p-2 text-label select-text">{node.text}</p>
            <Button type="button" variant="ghost" size="sm" className="size-6 shrink-0 p-0" aria-label={t('draw.code.copyWhat', { what: t('draw.inspect.text') })} title={t('draw.code.copy')}
              onClick={() => void copy(node.text, t('draw.inspect.text'))}>
              <Glyph name="copy" className="size-3.5" />
            </Button>
          </div>
        </Section>
      )}

      {(paints.length > 0 || strokes.length > 0) && (
        <Section title={t('draw.inspect.colors')}>
          <ul className="flex flex-col gap-1.5">
            {paints.map(({ p, label }, i) => <PaintRow key={`f${i}`} paint={p} label={label} node={node} copy={copy} />)}
            {strokes.map((s, i) => (
              <PaintRow key={`s${i}`} paint={s.paint} node={node} copy={copy}
                label={t('draw.inspect.strokeDetail', { n: i + 1, width: r2(s.width), align: t(`draw.strokeAlign.${s.align ?? 'center'}`) })} />
            ))}
          </ul>
        </Section>
      )}

      {own && (
        <Section title={t('draw.inspect.css')}>
          <div className="mb-1.5 flex justify-end">
            <Button type="button" size="sm" variant="ghost" onClick={() => void copy(own.css, 'CSS')} aria-label={t('draw.code.copyWhat', { what: 'CSS' })}>
              <Glyph name="copy" className="size-3.5" /> {t('draw.code.copy')}
            </Button>
          </div>
          <pre tabIndex={0} aria-label={t('draw.inspect.cssOf', { name: node.name })}
            className="max-h-[40vh] overflow-auto whitespace-pre rounded-md bg-sunken p-2.5 font-mono text-caption outline-none select-text focus-visible:ring-2 focus-visible:ring-focus">{own.css}</pre>
          {own.notes.map((n, i) => <p key={i} className="mt-1.5 text-caption text-tertiary">{n}</p>)}
        </Section>
      )}

      {(node.a11y.label || node.a11y.description || node.a11y.decorative || ('tag' in node && node.tag)) && (
        <Section title={t('draw.inspector.accessibility')}>
          <dl>
            {'tag' in node && node.tag && <Value label={t('draw.inspect.element')} value={`<${node.tag}>`} />}
            {node.a11y.decorative && <Value label={t('draw.inspector.decorative')} value='aria-hidden="true"' />}
            {node.a11y.label && <Value label={t('draw.inspector.a11yLabel')} value={node.a11y.label} copy={copy} />}
            {node.a11y.description && <Value label={t('draw.inspector.a11yDescription')} value={node.a11y.description} copy={copy} />}
          </dl>
        </Section>
      )}

      <details className="border-b border-subtle">
        <summary className="cursor-pointer px-4 py-3 text-label-sm font-semibold text-secondary outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus">
          {t('draw.inspect.fullCode')}
        </summary>
        <DrawCodePanel editor={editor} />
      </details>

      <ExportSection editor={editor} ids={ids} />
    </div>
  )
}
