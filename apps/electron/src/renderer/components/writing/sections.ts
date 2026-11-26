/**
 * The Writing view's sections: the label key and glyph for each, shared by the sidebar, the navigator header
 * and the navigator's empty states. Labels are i18n keys (resolved where they render, never here).
 */

import type { GlyphName } from '@craft-agent/ui'
import type { WritingEntry } from '@craft-agent/shared/writing/types'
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

/** How long a draft counts as Recent */
export const RECENT_DAYS = 14
export const RECENT_LIMIT = 50

/**
 * The drafts a section lists, in its order:
 * - today: today's daily note first, then drafts touched today (newest first)
 * - drafts: everything but daily notes, newest first
 * - daily: daily notes, latest day first
 * - starred / pinned: flagged drafts, newest first
 * - recent: anything touched in the last two weeks, newest first, at most 50
 * - folder:<path>: drafts directly in that folder, by title
 */
export function entriesForSection(
  entries: WritingEntry[],
  section: WritingSection,
  now: Date = new Date(),
): WritingEntry[] {
  const newest = (a: WritingEntry, b: WritingEntry) => b.modifiedAt - a.modifiedAt
  if (section.startsWith('folder:')) {
    const folder = section.slice('folder:'.length)
    return entries.filter(e => e.folder === folder).sort((a, b) => a.title.localeCompare(b.title))
  }
  switch (section) {
    case 'today': {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
      const today = localDayString(now)
      const note = entries.filter(e => e.day === today)
      const touched = entries.filter(e => !e.day && e.modifiedAt >= start).sort(newest)
      return [...note, ...touched]
    }
    case 'drafts': return entries.filter(e => !e.day).sort(newest)
    case 'daily': return entries.filter(e => e.day).sort((a, b) => b.day!.localeCompare(a.day!))
    case 'starred': return entries.filter(e => e.starred).sort(newest)
    case 'pinned': return entries.filter(e => e.pinned).sort(newest)
    case 'recent': {
      const since = now.getTime() - RECENT_DAYS * 24 * 60 * 60 * 1000
      return entries.filter(e => e.modifiedAt >= since).sort(newest).slice(0, RECENT_LIMIT)
    }
    default: return []
  }
}

export function localDayString(at: Date): string {
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
}

export interface DayDraft {
  entry: WritingEntry
  /** Words this draft gained that day (0 when it was only edited down or renamed) */
  added: number
}

/**
 * The drafts written on a day, for Today's "Also written that day": every draft the log says
 * gained words that day, plus any changed that day without gaining any. Daily notes are left
 * out (the day's own note is the page itself). Newest first.
 */
export function draftsForDay(
  entries: WritingEntry[],
  fileLog: Record<string, Record<string, number>>,
  day: string,
): DayDraft[] {
  const logged = fileLog[day] ?? {}
  return entries
    .filter(e => !e.day && ((logged[e.path] ?? 0) > 0 || localDayString(new Date(e.modifiedAt)) === day))
    .sort((a, b) => b.modifiedAt - a.modifiedAt)
    .map(entry => ({ entry, added: logged[entry.path] ?? 0 }))
}
