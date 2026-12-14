/**
 * The brush bar: what the brush tool paints with, picked before drawing, as in Figma Draw. It sits
 * just above the floating toolbar while the brush is the tool.
 *
 * Each brush is a radio button with a preview drawn by the same brush geometry the canvas uses, and
 * a name for screen readers. Width, colour and the hand-drawn wobble sit beside them. The choice is
 * the editor's (not the drawing's), so it stays as you switch tools and back.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import { brushedStroke, networkFromSubpaths, type StrokeBrush } from '@craft-agent/draw'
import { Button } from '@/components/ui/button'
import { ColorPicker } from '@/components/ui/color-picker'
import { cn } from '@/lib/utils'
import { NumberField, normalizeHex } from './DrawInspector'
import { BRUSH_CHOICES, brushId } from './DrawEffectsInspector'
import type { DrawingEditor } from './useDrawingEditor'

/** An S-curve across a 44 × 20 box, the stroke every preview draws */
const SAMPLE = networkFromSubpaths([{
  closed: false,
  points: [{ x: 4, y: 14, out: { x: 8, y: -12 } }, { x: 22, y: 10, in: { x: -6, y: -4 }, out: { x: 6, y: 4 } }, { x: 40, y: 6, in: { x: -8, y: 12 } }],
}])

function Preview({ brush, color }: { brush: StrokeBrush; color: string }) {
  const d = React.useMemo(() => brushedStroke(SAMPLE, { paint: { type: 'solid', color, opacity: 1 }, width: brush.type === 'scatter' ? 4 : 5, cap: 'round', join: 'round', dash: [], brush }, 'bar')?.d ?? '', [brush, color])
  return (
    <svg aria-hidden="true" viewBox="0 0 44 20" className="h-5 w-11">
      <path d={d} fill={color} />
    </svg>
  )
}

export function DrawBrushBar({ editor }: { editor: DrawingEditor }) {
  const { t } = useTranslation()
  const style = editor.brushStyle
  const set = (patch: Partial<typeof style>) => editor.setBrushStyle({ ...style, ...patch })
  const current = brushId(style.brush)
  return (
    <div role="toolbar" aria-label={t('draw.brush.bar')}
      className="absolute bottom-[4.5rem] left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-subtle bg-background p-1 shadow-elev-2">
      <div role="radiogroup" aria-label={t('draw.brush.label')} className="flex items-center gap-0.5">
        {BRUSH_CHOICES.map(c => (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={current === c.id}
            aria-label={t(`draw.brush.preset.${c.brush.preset}`)}
            title={t(`draw.brush.preset.${c.brush.preset}`)}
            onClick={() => set({ brush: c.brush })}
            className={cn('flex h-9 min-w-12 items-center justify-center rounded-md px-1 text-primary outline-none focus-visible:ring-2 focus-visible:ring-focus',
              current === c.id ? 'bg-fill-selected ring-1 ring-inset ring-focus' : 'hover:bg-fill-hover')}
          >
            <Preview brush={c.brush} color={style.color} />
          </button>
        ))}
      </div>
      <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
      <div className="w-20">
        <NumberField label={t('draw.brush.width')} short="W" min={0.5} max={200} step={0.5} value={style.width} onCommit={v => set({ width: v })} />
      </div>
      <ColorPicker value={style.color} ariaLabel={t('draw.brush.color')} onChange={c => { const v = normalizeHex(c); if (v) set({ color: v }) }} />
      <Button type="button" variant="ghost" size="sm" aria-pressed={style.dynamic} title={t('draw.brush.dynamic')}
        onClick={() => set({ dynamic: !style.dynamic })} className={cn('h-9 gap-1.5 px-2', style.dynamic && 'bg-fill-selected')}>
        <Glyph name="pen" className="size-4" />
        <span className="text-label-sm">{t('draw.brush.dynamic')}</span>
      </Button>
    </div>
  )
}
