/**
 * A library tile's preview: the app's soft branding first, the real content fading in over it.
 *
 * Three layers, back to front:
 *  1. The brand wash: the app's tint (a theme role, never a fixed hue) with a faint dot grid,
 *     like paper or a canvas, and the app's mark in a raised chip at the centre. This is what an
 *     empty drawing, an uncaptured page or a slow thumbnail shows, so a tile is never a blank box.
 *  2. The preview image. It starts transparent, slightly enlarged and softly blurred, and settles
 *     in once it has decoded. Under reduced motion --motion-scale is 0, so the scale and blur
 *     collapse and only the fade remains.
 *  3. Once the image is in, the mark moves to a small chip in the corner and stays there: the
 *     soft branding that says which app the thumbnail belongs to.
 *
 * Purely decorative (aria-hidden): the tile around it carries the name and the description.
 */

import * as React from 'react'
import { cn } from '@/lib/utils'

export interface PreviewWellProps {
  /** Image URL or data URL; absent until there is one (the brand wash shows meanwhile) */
  src?: string | null
  /** The app's mark, a 16px icon (a Lookout glyph or the page kind's icon) */
  mark: React.ReactNode
  /** CSS colour for the wash, from a theme role, e.g. `var(--accent-tint)` */
  tint: string
  /** How the image fills the well: `cover` crops (web pages), `contain` shows it whole (drawings) */
  fit?: 'cover' | 'contain'
  /** Ref for lazy loading (useInView) */
  wellRef?: React.Ref<HTMLDivElement>
  className?: string
}

export function PreviewWell({ src, mark, tint, fit = 'cover', wellRef, className }: PreviewWellProps) {
  const [loaded, setLoaded] = React.useState(false)
  // A new image starts its fade over; the same one already decoded stays put
  React.useEffect(() => { setLoaded(false) }, [src])

  return (
    <div
      ref={wellRef}
      aria-hidden
      className={cn('relative aspect-[16/10] w-full overflow-hidden border-b border-subtle bg-sunken', className)}
    >
      {/* 1. Brand wash: tint + dot grid, fading out toward the edges */}
      <div
        className="absolute inset-0"
        style={{
          backgroundColor: tint,
          backgroundImage: 'radial-gradient(color-mix(in oklab, var(--foreground) 9%, transparent) 1px, transparent 1.2px)',
          backgroundSize: '14px 14px',
          maskImage: 'radial-gradient(120% 100% at 50% 45%, #000 55%, transparent 100%)',
          WebkitMaskImage: 'radial-gradient(120% 100% at 50% 45%, #000 55%, transparent 100%)',
        }}
      />
      <span
        className={cn(
          'absolute left-1/2 top-1/2 grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-raised text-secondary shadow-elev-1',
          'transition-opacity duration-300 ease-out',
          loaded ? 'opacity-0' : 'opacity-100',
        )}
      >
        {mark}
      </span>

      {/* 2. The preview, settling in over the wash */}
      {src && (
        <img
          src={src}
          alt=""
          decoding="async"
          loading="lazy"
          draggable={false}
          onLoad={() => setLoaded(true)}
          onError={() => setLoaded(false)}
          className={cn(
            'absolute inset-0 h-full w-full',
            fit === 'cover' ? 'object-cover object-top' : 'object-contain p-3',
            'transition-[opacity,transform,filter] duration-500 ease-out',
          )}
          style={{
            opacity: loaded ? 1 : 0,
            transform: loaded ? 'none' : 'scale(calc(1 + 0.03 * var(--motion-scale, 1)))',
            // A shown-whole image (a drawing) sits on the wash like a sheet on a canvas
            filter: loaded
              ? (fit === 'contain' ? 'drop-shadow(0 1px 1px rgb(0 0 0 / 0.08)) drop-shadow(0 4px 10px rgb(0 0 0 / 0.10))' : 'none')
              : 'blur(calc(6px * var(--motion-scale, 1)))',
          }}
        />
      )}

      {/* 3. Soft branding left on the finished thumbnail */}
      <span
        className={cn(
          'absolute bottom-2 left-2 grid size-6 place-items-center rounded-md bg-raised/85 text-secondary shadow-elev-1 backdrop-blur-sm [&_svg]:size-3.5',
          'transition-opacity delay-150 duration-300 ease-out',
          loaded ? 'opacity-100' : 'opacity-0',
        )}
      >
        {mark}
      </span>
    </div>
  )
}
