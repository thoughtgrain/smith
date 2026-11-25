/**
 * Newt's sections: the label key and glyph for each, shared by the sidebar, the navigator header
 * and the navigator's empty states. Labels are i18n keys (resolved where they render, never here).
 */

import type { GlyphName } from '@craft-agent/ui'
import { WRITING_SECTIONS, type WritingSection } from '../../../shared/types'

export interface WritingSectionInfo {
  section: WritingSection
  labelKey: string
  glyph: GlyphName
}

const INFO: Record<(typeof WRITING_SECTIONS)[number], Omit<WritingSectionInfo, 'section'>> = {
  today: { labelKey: 'writing.today', glyph: 'today' },
  drafts: { labelKey: 'writing.drafts', glyph: 'pen' },
  daily: { labelKey: 'writing.daily', glyph: 'calendar' },
  starred: { labelKey: 'writing.starred', glyph: 'star' },
  pinned: { labelKey: 'writing.pinned', glyph: 'pin' },
  recent: { labelKey: 'writing.recent', glyph: 'history' },
}

/** The fixed sections, in sidebar order (folders follow them). */
export const WRITING_SECTION_LIST: WritingSectionInfo[] = WRITING_SECTIONS.map(section => ({ section, ...INFO[section] }))

export function writingSectionInfo(section: WritingSection): WritingSectionInfo {
  if (section.startsWith('folder:')) {
    return { section, labelKey: 'writing.folders', glyph: 'folder' }
  }
  return { section, ...INFO[section as (typeof WRITING_SECTIONS)[number]] }
}

/** A folder section's display name: its last path part. */
export function folderName(section: WritingSection): string | null {
  if (!section.startsWith('folder:')) return null
  const path = section.slice('folder:'.length)
  return path.split('/').pop() || path
}
