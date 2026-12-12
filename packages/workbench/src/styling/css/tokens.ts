/**
 * Design tokens in a plain CSS project are its custom properties: `--space-4: 1rem` on `:root`.
 * I read the ones declared on `:root`, `html`, `:host` or in an `@theme` block (Tailwind v4's
 * theme variables are plain custom properties too), and sort each into the kind of value it holds,
 * so the inspector can offer spacing tokens for padding and colour tokens for fill.
 *
 * The kind comes from the value first (`#0b0b0c` is a colour whatever its name says), then from
 * common naming (`--space-*`, `--radius-*`, `--font-size-*`, `--text-*`).
 */

import type { CssSheet } from './parse'

export type TokenKind = 'color' | 'space' | 'size' | 'radius' | 'weight' | 'font' | 'shadow' | 'other'

export interface CssToken {
  /** With the dashes: `--space-4` */
  name: string
  value: string
  kind: TokenKind
  /** Project-relative stylesheet that declares it */
  file: string
}

const TOKEN_SCOPES = /^(:root|html|:host)$/

const COLOR_VALUE = /^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)\(.*\)|transparent|currentcolor|white|black)$/i
const LENGTH_VALUE = /^(-?[\d.]+(px|rem|em|ch|ex|vh|vw|vmin|vmax|%|svh|dvh|lh|rlh)?|clamp\(.*\)|calc\(.*\)|min\(.*\)|max\(.*\))$/i

export function classifyToken(name: string, value: string): TokenKind {
  const n = name.replace(/^--/, '').toLowerCase()
  const v = value.trim()
  if (COLOR_VALUE.test(v) || /(^|-)(color|colour|clr)(-|$)/.test(n)) return 'color'
  if (/radius|rounded/.test(n)) return 'radius'
  if (/(font-)?weight/.test(n) || (/^(font|fw)-/.test(n) && /^\d{3}$/.test(v))) return 'weight'
  if (/shadow/.test(n)) return 'shadow'
  if (/^(font-size|text|fs|type|step)(-|$)|font-size/.test(n) && LENGTH_VALUE.test(v)) return 'size'
  if (/^(font|family|ff)(-|$)/.test(n)) return 'font'
  if (/^(space|spacing|gap|gutter|pad|padding|margin|size|s|sp)(-|$)/.test(n) && LENGTH_VALUE.test(v)) return 'space'
  return 'other'
}

/** Every token a sheet declares in a token scope, in source order */
export function readTokens(sheet: CssSheet, file: string): CssToken[] {
  const out: CssToken[] = []
  for (const b of sheet.blocks) {
    const scoped = b.kind === 'rule'
      ? b.prelude.split(',').some(s => TOKEN_SCOPES.test(s.trim()))
      : /^@theme\b/.test(b.prelude)
    if (!scoped) continue
    for (const d of b.declarations) {
      if (!d.property.startsWith('--') || d.property.includes('--', 2)) continue
      out.push({ name: d.property, value: d.value, kind: classifyToken(d.property, d.value), file })
    }
  }
  return out
}

/** Later sheets win for a name that's declared twice, as the cascade would have it */
export function mergeTokens(lists: CssToken[][]): CssToken[] {
  const byName = new Map<string, CssToken>()
  for (const list of lists) for (const t of list) byName.set(t.name, t)
  return [...byName.values()]
}
