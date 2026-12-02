/**
 * DiffIcons - icons for the diff viewer controls, drawn from the Lookout glyph library
 * (lookout_icons.py in thoughtgrain/glyphs) like every other icon in the app.
 *
 * - Split: two panes side by side (`compare`), shown in unified mode to switch to split
 * - Unified: one column of lines (`outline`), shown in split mode to switch to unified
 * - Background: stacked layers (`layers`), the toggle for line backgrounds
 */

import * as React from 'react'
import { Glyph } from '../icons/Glyph'

interface IconProps {
  className?: string
}

export function DiffSplitIcon({ className }: IconProps) {
  return <Glyph name="compare" size={16} className={className} />
}

export function DiffUnifiedIcon({ className }: IconProps) {
  return <Glyph name="outline" size={16} className={className} />
}

export function DiffBackgroundIcon({ className }: IconProps) {
  return <Glyph name="layers" size={16} className={className} />
}
