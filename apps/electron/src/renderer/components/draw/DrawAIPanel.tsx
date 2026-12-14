/**
 * The AI panel: design by asking, with Smith's own chat and models. A request ("a sign-up screen", "make these cards denser",
 * "dark mode for this frame") goes to a Smith chat that changes the drawing with Draw's session
 * tools. Every change lands in the open editor as it's made, as an undo step named for what the
 * chat did, so Undo takes it back like any other edit.
 *
 * The request is about the selection when there is one, else the page in view. Follow-ups continue
 * the same chat until "New chat". Quick actions are the usual requests, filled in for the
 * selection. ⌘Return (Ctrl+Return) sends; Return alone makes a new line.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import { getNode } from '@craft-agent/draw'
import { useNavigation } from '@/contexts/NavigationContext'
import { routes } from '@/lib/navigate'
import { Button } from '@/components/ui/button'
import type { DrawingEditor } from './useDrawingEditor'

interface Ask {
  text: string
  sessionId: string
  done: boolean
  /** The changes the chat made while this request ran */
  changes: string[]
}

const QUICK = ['screen', 'variations', 'denser', 'dark', 'rename', 'content', 'accessible'] as const

export function DrawAIPanel({ editor, workspaceId, slug }: { editor: DrawingEditor; workspaceId: string; slug: string }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const [text, setText] = React.useState('')
  const [asks, setAsks] = React.useState<Ask[]>([])
  const [sending, setSending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const sessionId = asks[0]?.sessionId
  const running = asks[0] && !asks[0].done
  const id = 'draw-ai-prompt'

  const selected = editor.selection.map(s => getNode(editor.doc, s)).filter(Boolean)
  const scope = selected.length === 1
    ? t('draw.ai.scopeOne', { name: selected[0]!.name })
    : selected.length > 1 ? t('draw.ai.scopeMany', { count: selected.length }) : t('draw.ai.scopePage')

  // The chat's changes and the end of its turn
  React.useEffect(() => {
    const offChange = window.electronAPI.onDrawingsChanged((ws, _l, changed, change) => {
      if (ws !== workspaceId || changed !== slug || !change) return
      setAsks(a => (a[0] && !a[0].done ? [{ ...a[0], changes: [...a[0].changes, change.label] }, ...a.slice(1)] : a))
    })
    const offDone = window.electronAPI.onDrawAskDone(e => {
      if (e.workspaceId !== workspaceId || e.slug !== slug) return
      setAsks(a => a.map(x => (x.sessionId === e.sessionId && !x.done ? { ...x, done: true } : x)))
      editor.announce(t('draw.ai.done'))
    })
    return () => { offChange(); offDone() }
  }, [workspaceId, slug, editor, t])

  const send = async (request: string) => {
    const body = request.trim()
    if (!body || sending) return
    setSending(true)
    setError(null)
    try {
      const res = await window.electronAPI.askDraw(workspaceId, slug, { text: body, pageId: editor.pageId, selection: editor.selection, sessionId })
      setAsks(a => [{ text: body, sessionId: res.sessionId, done: false, changes: [] }, ...a])
      setText('')
      editor.announce(t('draw.ai.started'))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <form
        className="flex flex-col gap-2 border-b border-subtle px-4 py-3"
        onSubmit={e => { e.preventDefault(); void send(text) }}
      >
        <label htmlFor={id} className="text-label font-semibold">{t('draw.ai.label')}</label>
        <p className="text-caption text-secondary">{scope}</p>
        <textarea
          id={id}
          value={text}
          rows={4}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send(text) } }}
          placeholder={t('draw.ai.placeholder')}
          className="field-surface w-full resize-y rounded-md px-2.5 py-2 text-label leading-relaxed"
        />
        <div className="flex items-center justify-between gap-2">
          <Button type="button" variant="ghost" size="sm" disabled={!sessionId || !!running} onClick={() => setAsks([])}>
            {t('draw.ai.newChat')}
          </Button>
          <Button type="submit" size="sm" disabled={!text.trim() || sending}>
            <Glyph name="spark" className="size-3.5" /> {t('draw.ai.send')}
          </Button>
        </div>
        {error && <p role="alert" className="text-caption text-destructive">{error}</p>}
      </form>

      <section aria-labelledby={`${id}-quick`} className="border-b border-subtle px-4 py-3">
        <h3 id={`${id}-quick`} className="mb-2 text-label-sm font-semibold text-secondary">{t('draw.ai.quick')}</h3>
        <ul className="flex flex-wrap gap-1.5">
          {QUICK.map(q => (
            <li key={q}>
              <Button type="button" size="sm" variant="secondary" disabled={sending || !!running} onClick={() => void send(t(`draw.ai.q.${q}Prompt`))}>
                {t(`draw.ai.q.${q}`)}
              </Button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby={`${id}-log`} className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <h3 id={`${id}-log`} className="sr-only">{t('draw.ai.history')}</h3>
        {asks.length === 0 ? (
          <p className="text-caption text-secondary">{t('draw.ai.empty')}</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {asks.map((a, i) => (
              <li key={`${a.sessionId}-${asks.length - i}`} className="rounded-md bg-raised p-3 shadow-elev-1">
                <p className="text-label">{a.text}</p>
                <p className="mt-1.5 inline-flex items-center gap-1.5 text-caption text-secondary" role={i === 0 ? 'status' : undefined}>
                  <Glyph name={a.done ? 'check' : 'spinner'} className={a.done ? 'size-3' : 'size-3 motion-safe:animate-spin'} />
                  {a.done ? t('draw.ai.changes', { count: a.changes.length }) : t('draw.ai.working', { count: a.changes.length })}
                </p>
                {a.changes.length > 0 && (
                  <ul className="mt-1.5 list-disc pl-4 text-caption text-secondary">
                    {a.changes.map((c, j) => <li key={j}>{c}</li>)}
                  </ul>
                )}
                <Button type="button" variant="link" size="sm" className="mt-1" onClick={() => navigate(routes.view.allSessions(a.sessionId), { newPanel: true })}>
                  {t('draw.ai.openChat')}
                </Button>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  )
}
