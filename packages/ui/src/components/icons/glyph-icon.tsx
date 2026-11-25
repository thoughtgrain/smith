/**
 * A glyph as a Lucide-shaped component, for the compatibility module
 * (lucide-compat.generated.tsx): same props, same `forwardRef` shape, so every call site that
 * took a Lucide icon (as an element or as a component prop typed `LucideIcon`) takes a glyph.
 *
 * Size, as Lucide reads it: the `size` prop, else the Tailwind size in `className`, else 24.
 * Lucide's `strokeWidth` and `absoluteStrokeWidth` are accepted and ignored: the library's
 * stroke rule decides, so every icon in the app has one weight (Glyph.tsx). When the only size
 * is the default, the real size usually comes from a parent's CSS (`[&_svg]:size-4`), so the
 * glyph scales its stroke with the drawing instead, which the rule gives at 16, 20 and 24.
 */

import * as React from 'react'
import { Glyph, sizeFromClassName } from './Glyph'
import type { GlyphName } from './glyphs.generated'

export interface GlyphIconProps extends Omit<React.SVGProps<SVGSVGElement>, 'ref' | 'stroke' | 'strokeWidth' | 'name'> {
  size?: number | string
  color?: string
  /** Accepted for Lucide compatibility; the library's stroke rule is used instead */
  strokeWidth?: number | string
  /** Accepted for Lucide compatibility; ignored */
  absoluteStrokeWidth?: boolean
}

export type GlyphIcon = React.ForwardRefExoticComponent<GlyphIconProps & React.RefAttributes<SVGSVGElement>>

export function glyphIcon(name: GlyphName, displayName: string): GlyphIcon {
  const Icon = React.forwardRef<SVGSVGElement, GlyphIconProps>(function GlyphIconImpl(
    { size, color, strokeWidth: _strokeWidth, absoluteStrokeWidth: _absolute, className, style, 'aria-label': ariaLabel, ...rest },
    ref,
  ) {
    const known = size !== undefined || sizeFromClassName(className) !== null
    return (
      <Glyph
        {...rest}
        ref={ref}
        name={name}
        size={size ?? (known ? undefined : 24)}
        scaling={!known}
        label={typeof ariaLabel === 'string' ? ariaLabel : undefined}
        className={className}
        style={color ? { color, ...style } : style}
      />
    )
  })
  Icon.displayName = displayName
  return Icon
}
