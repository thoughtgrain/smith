/**
 * The Writing view's middle column: the drafts a section lists (sections.ts entriesForSection), with a
 * New Draft button. Each row is the draft's title, the start of its first paragraph, its word
 * count and when it was last changed. On Today the column is the month instead (WritingCalendar)
 * with the open day's drafts under it.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Glyph } from '@craft-agent/ui'
import { cn } from '@/lib/utils'
import { ScrollArea } from '@/components/ui/scroll-area'
import { EntityRow } from '@/components/ui/entity-row'
import { EntityListEmptyScreen } from '@/components/ui/entity-list-empty'
import { useNavigation } from '@/contexts/NavigationContext'
import { routes } from '../../../shared/routes'
import type { WritingNavigationState } from '../../../shared/types'
import { draftsForDay, entriesForSection, localDayString, writingSectionInfo } from './sections'
import { WritingCalendar } from './WritingCalendar'
import { parseDay } from './calendar'
import { useWritingLibrary } from './useWriting'
import { FromChatsFilter, FromSessionText } from '@/components/app-shell/FromSession'

export interface WritingNavigatorProps {
  navState: WritingNavigationState
  className?: string
}

export function WritingNavigator({ navState, className }: WritingNavigatorProps) {
  const { t, i18n } = useTranslation()
  const { navigate } = useNavigation()
  const { library, error } = useWritingLibrary()
  const info = writingSectionInfo(navState.section)
  const sectionEntries = React.useMemo(() => library ? entriesForSection(library.entries, navState.section) : [], [library, navState.section])
  // "From chats": only drafts a chat made. Offered once the section has one.
  const [fromChats, setFromChats] = React.useState(false)
  const anyFromChats = sectionEntries.some(e => e.sessionId)
  const entries = React.useMemo(() => fromChats && anyFromChats ? sectionEntries.filter(e => e.sessionId) : sectionEntries, [sectionEntries, fromChats, anyFromChats])
  const openPath = navState.details?.type === 'draft' ? navState.details.path : null
  const openDay = navState.details?.type === 'day' ? navState.details.date : null

  const when = React.useMemo(() => new Intl.DateTimeFormat(i18n.resolvedLanguage, { month: 'short', day: 'numeric' }), [i18n.resolvedLanguage])
  const time = React.useMemo(() => new Intl.DateTimeFormat(i18n.resolvedLanguage, { hour: 'numeric', minute: '2-digit' }), [i18n.resolvedLanguage])

  const newDraft = React.useCallback(async () => {
    try {
      const folder = navState.section.startsWith('folder:') ? navState.section.slice('folder:'.length) : ''
      const path = await window.electronAPI.createWritingDraft(t('writing.untitled'), folder)
      navigate(routes.view.writing(navState.section === 'today' ? 'drafts' : navState.section, { type: 'draft', path }))
    } catch (err) {
      console.error('[Writing] new draft failed:', err)
      toast.error(t('writing.newDraftFailed'))
    }
  }, [navState.section, navigate, t])

  const newDraftButton = (
    <button
      type="button"
      onClick={newDraft}
      className="inline-flex h-control items-center gap-1 rounded-md bg-raised px-2.5 text-label font-medium shadow-elev-1 state-overlay motion-press"
    >
      <Glyph name="plus" size={14} />
      {t('writing.newDraft')}
    </button>
  )

  if (error) {
    return (
      <div className={cn('flex flex-1 min-h-0 flex-col', className)}>
        <EntityListEmptyScreen icon={<Glyph name="warning" size={20} />} title={t('writing.libraryError')} description={error} />
      </div>
    )
  }

  if (navState.section === 'today') {
    const todayKey = localDayString(new Date())
    const day = openDay ?? todayKey
    const drafts = library ? draftsForDay(library.entries, library.fileLog ?? {}, day) : []
    const dayHeading = new Intl.DateTimeFormat(i18n.resolvedLanguage, { weekday: 'long', month: 'long', day: 'numeric' }).format(parseDay(day))
    return (
      <div className={cn('flex flex-1 min-h-0 flex-col', className)}>
        <ScrollArea className="flex-1">
          <WritingCalendar
            selected={day}
            today={todayKey}
            log={library?.log ?? {}}
            onSelect={date => navigate(routes.view.writing('today', { type: 'day', date }))}
          />
          <div className="mt-4 flex items-center gap-2 px-3 pb-1">
            <h3 className="flex-1 text-label font-semibold text-foreground">{dayHeading}</h3>
            {newDraftButton}
          </div>
          <h4 className="px-3 pb-1 pt-2 text-caption font-medium text-tertiary">{t('writing.calendar.alsoWritten')}</h4>
          {drafts.length === 0 ? (
            <p className="px-3 py-2 text-label-sm text-secondary">{t('writing.calendar.nothingElse')}</p>
          ) : (
            <ul aria-label={t('writing.calendar.alsoWritten')} className="pb-2">
              {drafts.map(({ entry, added }) => (
                <li key={entry.path}>
                  <EntityRow
                    isSelected={openPath === entry.path}
                    onClick={() => navigate(routes.view.writing('drafts', { type: 'draft', path: entry.path }))}
                    icon={<Glyph name="pen" size={14} className="text-tertiary" />}
                    title={entry.title}
                    titleTrailing={<span className="text-caption text-tertiary tabular-nums">{time.format(new Date(entry.modifiedAt))}</span>}
                    subtitle={
                      <span className="flex flex-col gap-0.5">
                        {entry.excerpt && <span className="line-clamp-2 text-tertiary">{entry.excerpt}</span>}
                        <span className="text-caption text-tertiary">
                          {added > 0 ? t('writing.calendar.wordsAdded', { count: added }) : t('writing.calendar.edited')}
                        </span>
                        {entry.sessionId && <FromSessionText sessionId={entry.sessionId} className="text-caption text-tertiary" />}
                      </span>
                    }
                  />
                </li>
              ))}
            </ul>
          )}
        </ScrollArea>
      </div>
    )
  }

  if (library && entries.length === 0) {
    return (
      <div className={cn('flex flex-1 min-h-0 flex-col', className)}>
        <EntityListEmptyScreen icon={<Glyph name={info.glyph} size={20} />} title={t(info.labelKey)} description={t('writing.emptySection')}>
          {newDraftButton}
        </EntityListEmptyScreen>
      </div>
    )
  }

  const today = new Date().toDateString()
  return (
    <div className={cn('flex flex-1 min-h-0 flex-col', className)}>
      <div className="flex items-center justify-end gap-2 px-3 pb-2">
        {anyFromChats && <FromChatsFilter pressed={fromChats} onPressedChange={setFromChats} />}
        {newDraftButton}
      </div>
      <ScrollArea className="flex-1">
        <ul aria-label={t(info.labelKey)} className="pb-2">
          {entries.map(entry => {
            const modified = new Date(entry.modifiedAt)
            const stamp = modified.toDateString() === today ? time.format(modified) : when.format(modified)
            const selected = entry.day ? openDay === entry.day : openPath === entry.path
            return (
              <li key={entry.path}>
                <EntityRow
                  isSelected={selected}
                  onClick={() => navigate(routes.view.writing(
                    navState.section,
                    entry.day ? { type: 'day', date: entry.day } : { type: 'draft', path: entry.path },
                  ))}
                  icon={<Glyph name={entry.day ? 'calendar' : entry.pinned ? 'pin' : 'pen'} size={14} className="text-tertiary" />}
                  title={entry.title}
                  titleTrailing={<span className="text-caption text-tertiary tabular-nums">{stamp}</span>}
                  subtitle={
                    <span className="flex flex-col gap-0.5">
                      {entry.excerpt && <span className="line-clamp-2 text-tertiary">{entry.excerpt}</span>}
                      <span className="text-caption text-tertiary">
                        {entry.starred && <span className="sr-only">{t('writing.starred')}, </span>}
                        {t('writing.words', { count: entry.words })}
                      </span>
                      {entry.sessionId && <FromSessionText sessionId={entry.sessionId} className="text-caption text-tertiary" />}
                    </span>
                  }
                />
              </li>
            )
          })}
        </ul>
      </ScrollArea>
    </div>
  )
}
