import * as React from 'react'
import { GLYPHS, GLYPHS_SMALL, GLYPH_NAMES, GLYPH_SMALL_MAX_PX, GLYPH_WIDTHS, glyphStroke, type GlyphName } from './glyphs.generated'

/**
 * A Lookout glyph: the one icon set for Smith and the Writing view, drawn from lookout_icons.py in thoughtgrain/glyphs
 * (see Icons/make_react.py for how the table is generated).
 *
 * Small drawings: a few glyphs (GLYPHS_SMALL) draw with fewer marks at 16 px and under.
 *
 * Size: the `size` prop in px, or else the Tailwind size in `className` (`size-4`, `h-3.5`,
 * `size-[18px]`…, the last one wins), or else 16. The stroke follows the library's rule for
 * that size (1 px up to 16, 1.25 up to 20, 1.5 above) and stays in screen pixels at any scale,
 * so every glyph in the app has the same weight. Pass `strokePx` only to override it on purpose.
 *
 * Accessibility: decorative (`aria-hidden`) unless it gets a `label`, which makes it an image
 * with that name. A glyph never carries meaning alone where colour is involved: the words next
 * to it or its label do.
 */
export interface GlyphProps extends Omit<React.SVGProps<SVGSVGElement>, 'stroke' | 'strokeWidth' | 'children'> {
  name: GlyphName
  /** Size in px; otherwise read from the Tailwind size class, else 16 */
  size?: number | string
  /** Accessible name; without it the glyph is decorative */
  label?: string
  /** Stroke override in screen px; leave unset to follow the library's rule */
  strokePx?: number
  /**
   * For a glyph sized only by a parent's CSS (its px unknown here): the stroke scales with the
   * drawing at 1.5 grid units, which is exactly the library's rule at 16, 20 and 24 px.
   */
  scaling?: boolean
}

/**
 * The drawing for a size: a few glyphs have a small one with fewer marks, used at
 * GLYPH_SMALL_MAX_PX and under (SMALL in lookout_icons.py, thoughtgrain/glyphs), where the full one closes up.
 */
function drawingFor(name: GlyphName, px: number): string | undefined {
  return (px <= GLYPH_SMALL_MAX_PX ? GLYPHS_SMALL[name] : undefined) ?? GLYPHS[name]
}

const scalingMarkup = new Map<string, string>()
function markupFor(name: GlyphName, px: number, scaling: boolean): string | undefined {
  const markup = drawingFor(name, px)
  if (!scaling || markup === undefined) return markup
  let scaled = scalingMarkup.get(markup)
  if (scaled === undefined) {
    scaled = markup.replace(/ vector-effect="non-scaling-stroke"/g, '')
    scalingMarkup.set(markup, scaled)
  }
  return scaled
}

const NAMES = new Set<string>(GLYPH_NAMES)

/** Whether a string names a glyph in the library (e.g. from a `glyph:<name>` icon value) */
export function isGlyphName(name: string): name is GlyphName {
  return NAMES.has(name)
}

/**
 * A glyph as an SVG string, for HTML built outside React (the composer's mention badges).
 * Decorative, at a fixed px size with the library's stroke rule. Unknown names give ''.
 */
export function glyphSvg(name: string, px: number, className = ''): string {
  if (!isGlyphName(name)) return ''
  const viewWidth = GLYPH_WIDTHS[name] ?? 24
  const cls = className ? ` class="${className.replace(/"/g, '')}"` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" data-glyph="${name}" width="${Math.round((px * viewWidth) / 24)}" height="${px}" viewBox="0 0 ${viewWidth} 24" fill="none" stroke="currentColor" stroke-width="${glyphStroke(px)}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"${cls}>${drawingFor(name, px)}</svg>`
}

const TAILWIND_SIZE = /(?:^|\s)(?:[a-z0-9-]+:)*(?:size|h|w)-(\d+(?:\.\d+)?|\[(\d+(?:\.\d+)?)px\])(?=\s|$)/g

/** The px size a Tailwind class list asks for (spacing scale: 1 = 4px), or null if none. */
export function sizeFromClassName(className: string | undefined): number | null {
  if (!className) return null
  let px: number | null = null
  for (const match of className.matchAll(TAILWIND_SIZE)) {
    px = match[2] !== undefined ? Number(match[2]) : Number(match[1]) * 4
  }
  return px
}

function sizeFromProp(size: number | string | undefined): number | null {
  if (size === undefined) return null
  const px = typeof size === 'number' ? size : Number.parseFloat(size)
  return Number.isFinite(px) && px > 0 ? px : null
}

export const Glyph = React.forwardRef<SVGSVGElement, GlyphProps>(function Glyph(
  { name, size, label, strokePx, scaling = false, className, style, ...rest },
  ref,
) {
  const px = sizeFromProp(size) ?? sizeFromClassName(className) ?? 16
  const markup = markupFor(name, px, scaling)
  if (markup === undefined) {
    if (process.env.NODE_ENV !== 'production') console.warn(`[Glyph] no glyph named "${name}"`)
    return null
  }
  const viewWidth = GLYPH_WIDTHS[name] ?? 24
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true as const }
  return (
    <svg
      ref={ref}
      data-glyph={name}
      data-glyph-scaling={scaling ? '' : undefined}
      xmlns="http://www.w3.org/2000/svg"
      width={Math.round((px * viewWidth) / 24)}
      height={px}
      viewBox={`0 0 ${viewWidth} 24`}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokePx ?? (scaling ? 1.5 : glyphStroke(px))}
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      className={className}
      style={{ flex: '0 0 auto', ...style }}
      {...a11y}
      {...rest}
      // Static markup from the generated table, never user input
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  )
})
