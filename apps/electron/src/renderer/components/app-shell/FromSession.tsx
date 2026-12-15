/**
 * "From <chat>": where a drawing, page or draft came from, when a chat made it.
 *
 * Assets record the id of the session that created them (drawing.sessionId, PageConfig.sessionId,
 * a draft's `session:` front matter line). This resolves that id to the chat's title through the
 * loaded session list. A chat that isn't loaded (deleted, or in another workspace: the Writing
 * library is shared across workspaces) still reads "From a chat", just without a link.
 *
 * Two shapes, because some tiles are a single button and a link can't sit inside a button:
 *  - FromSessionLink: a real button that opens the chat. Use it where the row has room for its
 *    own controls (Draw's tiles, an open draft's header).
 *  - FromSessionText: the same words, not interactive. Use it inside button-shaped tiles, and
 *    offer `useSessionSource().open` through the tile's own menu instead.
 */

import * as React from 'react'
import { useAtomValue } from 'jotai'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import { sessionMetaMapAtom } from '@/atoms/sessions'
import { useNavigation } from '@/contexts/NavigationContext'
import { routes } from '@/lib/navigate'
import { getSessionTitle } from '@/utils/session'
import { cn } from '@/lib/utils'

export interface SessionSource {
  /** The chat's title, when it's loaded */
  title?: string
  /** Opens the chat in a new panel; absent when the chat isn't loaded */
  open?: () => void
}

export function useSessionSource(sessionId: string | undefined): SessionSource | null {
  const metas = useAtomValue(sessionMetaMapAtom)
  const { navigate } = useNavigation()
  return React.useMemo(() => {
    if (!sessionId) return null
    const meta = metas.get(sessionId)
    if (!meta) return {}
    return {
      title: getSessionTitle(meta),
      open: () => navigate(routes.view.allSessions(sessionId), { newPanel: true }),
    }
  }, [sessionId, metas, navigate])
}

function useLabel(source: SessionSource): string {
  const { t } = useTranslation()
  return source.title ? t('assets.fromChat', { title: source.title }) : t('assets.fromAChat')
}

export function FromSessionLink({ sessionId, className }: { sessionId: string | undefined; className?: string }) {
  const source = useSessionSource(sessionId)
  const label = useLabel(source ?? {})
  if (!source) return null
  if (!source.open) return <FromSessionText sessionId={sessionId} className={className} />
  return (
    <button
      type="button"
      onClick={source.open}
      className={cn(
        'inline-flex min-h-6 min-w-0 max-w-full items-center gap-1 rounded-sm text-caption text-secondary outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-focus',
        className,
      )}
    >
      <Glyph name="chat" size={12} aria-hidden className="shrink-0" />
      <span className="truncate">{label}</span>
    </button>
  )
}

export function FromSessionText({ sessionId, className }: { sessionId: string | undefined; className?: string }) {
  const source = useSessionSource(sessionId)
  const label = useLabel(source ?? {})
  if (!source) return null
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1', className)}>
      <Glyph name="chat" size={12} aria-hidden className="shrink-0" />
      <span className="truncate">{label}</span>
    </span>
  )
}

/** "All / From chats" for a library header. A two-state toggle button (aria-pressed). */
export function FromChatsFilter({ pressed, onPressedChange }: { pressed: boolean; onPressedChange: (next: boolean) => void }) {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={() => onPressedChange(!pressed)}
      className={cn(
        'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-label-sm outline-none transition-colors duration-100 focus-visible:ring-2 focus-visible:ring-focus',
        pressed ? 'border-foreground/20 bg-foreground/10 font-medium text-foreground' : 'border-subtle text-secondary hover:bg-fill-hover hover:text-foreground',
      )}
    >
      <Glyph name={pressed ? 'check' : 'chat'} size={12} aria-hidden />
      {t('assets.fromChatsFilter')}
    </button>
  )
}
