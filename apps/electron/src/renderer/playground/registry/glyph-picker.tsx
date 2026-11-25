/**
 * The glyph picker in the playground: the real GlyphPicker on a sample tile, saving to local
 * state instead of a workspace, so its keyboard path and search can be tried on their own.
 */

import * as React from 'react'
import type { ComponentEntry } from './types'
import { Glyph, isGlyphName } from '@craft-agent/ui'
import { GlyphPicker } from '@/components/ui/glyph-picker'
import { glyphNameFromIcon } from '@craft-agent/shared/utils/icon-constants'

function GlyphPickerDemo({ initial = 'glyph:mail' }: { initial?: string }) {
  const [icon, setIcon] = React.useState<string | undefined>(initial || undefined)
  const name = glyphNameFromIcon(icon)
  return (
    <div className="flex items-center gap-3.5 p-6">
      <div className="size-9 shrink-0 overflow-hidden rounded-md ring-1 ring-[var(--border-strong)]">
        <GlyphPicker value={icon} onChange={next => setIcon(next ?? undefined)} label="Change icon for Mail">
          <span className="flex size-full items-center justify-center bg-[var(--fill-hover)] text-foreground">
            {name && isGlyphName(name) ? <Glyph name={name} size={20} /> : <Glyph name="globe" size={20} />}
          </span>
        </GlyphPicker>
      </div>
      <div>
        <h2 className="text-title text-foreground">Mail</h2>
        <p className="text-label-sm text-secondary">{icon ?? 'Default icon'}</p>
      </div>
    </div>
  )
}

export const glyphPickerComponents: ComponentEntry[] = [
  {
    id: 'glyph-picker',
    name: 'Glyph picker',
    category: 'Icons',
    description: 'Choose a source, skill or status icon from the Lookout glyph library: search, arrows to move, Enter to pick',
    component: GlyphPickerDemo,
    layout: 'top',
    props: [
      { name: 'initial', description: 'Starting icon value', control: { type: 'string' }, defaultValue: 'glyph:mail' },
    ],
  },
]
