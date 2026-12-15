/**
 * Home's check-in: once a day, one question about a real moment from recent chats (learning/types.ts),
 * and at the start of a week, a look back at what changed. It sits above the chat box as its own
 * object, a ticket with a dated stub, so it reads as a short check-in rather than another panel.
 *
 * Tap a likely answer or write your own; Smith drafts a one-line lesson from it, and nothing is kept
 * until you save that lesson (for the chat's project, or for all chats). "Not today" hides it until
 * tomorrow.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { DailyQuestion as Question, LessonScope, WeekLookBack } from '@smith/shared/learning/types'
import { localDay } from '@smith/shared/learning/week'
import { cn } from '@/lib/utils'
import { routes } from '@/lib/navigate'
import { useNavigation } from '@/contexts/NavigationContext'
import { Glyph } from '@smith/ui'

/** While the local model writes the question, Home asks again this often, this many times. */
const POLL_MS = 15_000
const POLL_TRIES = 16
/** Where the stub ends and the perforation runs (px) */
const STUB = 104

const pill = 'inline-flex min-h-9 items-center rounded-full px-3.5 text-label font-medium outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-60'
const primary = cn(pill, 'bg-accent-solid text-on-accent')
const choice = cn(pill, 'border border-[color-mix(in_oklab,var(--foreground)_18%,transparent)] bg-background/60 text-foreground hover:bg-background')
const quiet = 'rounded-sm text-label font-medium text-secondary underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-focus'

/** Whether the check-in is open; it starts as a small tag so Home opens calm. */
const OpenContext = React.createContext<{ open: boolean; setOpen(open: boolean): void }>({ open: false, setOpen: () => {} })

/**
 * Closed: a small tag ("Check-in · one question about …") that opens it. Open: the ticket, a dated
 * stub, a perforation with two notches, and the body, with a way to fold it back to the tag.
 */
function Ticket({ label, tag, stubTop, stubBig, headingId, children }: { label: string; tag: string; stubTop: string; stubBig: string; headingId: string; children: React.ReactNode }) {
  const { t } = useTranslation()
  const { open, setOpen } = React.useContext(OpenContext)
  const bodyId = React.useId()

  if (!open) {
    return (
      <div>
        <button
          type="button"
          aria-expanded={false}
          aria-controls={bodyId}
          onClick={() => setOpen(true)}
          className="inline-flex min-h-9 max-w-full items-center gap-2 rounded-full py-1 pl-1.5 pr-3.5 text-label text-foreground shadow-elev-1 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
          style={{ background: 'color-mix(in oklab, var(--background) 90%, #e7c98f 10%)' }}
        >
          <span className="rounded-full bg-foreground/[0.07] px-2 py-0.5 text-label-sm font-semibold text-foreground">{label}</span>
          <span className="truncate">{tag}</span>
          <Glyph name="chevron-down" className="size-3 shrink-0 text-secondary" />
        </button>
      </div>
    )
  }

  const notch = (y: string) => `radial-gradient(circle 9px at ${STUB}px ${y}, transparent 8.5px, #000 9.5px)`
  const mask = `${notch('0')}, ${notch('100%')}`
  return (
    <section
      id={bodyId}
      aria-labelledby={headingId}
      className="relative flex min-h-[132px] overflow-hidden rounded-2xl shadow-elev-2"
      style={{
        background: 'color-mix(in oklab, var(--background) 90%, #e7c98f 10%)',
        WebkitMaskImage: mask,
        maskImage: mask,
        WebkitMaskComposite: 'source-in',
        maskComposite: 'intersect',
      }}
    >
      <div aria-hidden className="flex shrink-0 flex-col items-center justify-center gap-0.5 px-2 text-center" style={{ width: STUB }}>
        <span className="text-label-sm font-semibold tracking-wide text-secondary">{label}</span>
        <span className="text-label text-secondary">{stubTop}</span>
        <span className="font-serif text-[2.5rem] leading-none text-foreground">{stubBig}</span>
      </div>
      <div aria-hidden className="my-3 w-0 border-l-2 border-dashed border-[color-mix(in_oklab,var(--foreground)_22%,transparent)]" />
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-3 px-5 py-4">{children}</div>
      <button
        type="button"
        onClick={() => setOpen(false)}
        aria-label={t('home.checkIn.fold')}
        title={t('home.checkIn.fold')}
        className="absolute right-2 top-2 grid size-8 place-items-center rounded-full text-secondary outline-none hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus"
      >
        <Glyph name="chevron-down" className="size-3.5 rotate-180" />
      </button>
    </section>
  )
}

function CheckInInner() {
  const { t, i18n } = useTranslation()
  const { navigate } = useNavigation()
  const day = React.useMemo(() => localDay(new Date()), [])
  const [question, setQuestion] = React.useState<Question | null>(null)
  const [look, setLook] = React.useState<WeekLookBack | null>(null)
  const [writing, setWriting] = React.useState(false)
  const [answer, setAnswer] = React.useState('')
  const [lesson, setLesson] = React.useState('')
  const [scope, setScope] = React.useState<LessonScope>('everywhere')
  const [busy, setBusy] = React.useState<null | 'answer' | 'save'>(null)
  const [saved, setSaved] = React.useState(false)
  const headingId = React.useId()
  const answerId = React.useId()
  const lessonId = React.useId()

  const now = new Date()
  const weekday = new Intl.DateTimeFormat(i18n.resolvedLanguage, { weekday: 'short' }).format(now)
  const dayNumber = String(now.getDate())

  React.useEffect(() => {
    let live = true
    let tries = 0
    let timer: number | undefined
    const ask = async () => {
      try {
        const result = await window.electronAPI.getTodayQuestion(day)
        if (!live) return
        if (result.state === 'ready') {
          setQuestion(result.question)
          if (result.question.lesson) {
            setLesson(result.question.lesson.text)
            setScope(result.question.lesson.scope)
          }
        } else if (result.state === 'pending' && ++tries < POLL_TRIES) {
          timer = window.setTimeout(ask, POLL_MS)
        }
      } catch (err) {
        console.warn('[Home] check-in unavailable:', err)
      }
    }
    void ask()
    window.electronAPI.getWeekLookBack(day).then(l => { if (live) setLook(l) }).catch(() => {})
    return () => { live = false; window.clearTimeout(timer) }
  }, [day])

  const send = async (text: string) => {
    const clean = text.trim()
    if (!clean) return
    setBusy('answer')
    try {
      const next = await window.electronAPI.answerQuestion(day, clean)
      setQuestion(next)
      setLesson(next.lesson?.text ?? clean)
      setScope(next.lesson?.scope ?? 'everywhere')
    } catch (err) {
      toast.error(t('home.question.failed'), { description: err instanceof Error ? err.message : undefined })
    } finally {
      setBusy(null)
    }
  }

  const save = async () => {
    setBusy('save')
    try {
      setQuestion(await window.electronAPI.saveLesson(day, lesson, scope))
      setSaved(true)
    } catch (err) {
      toast.error(t('home.question.saveFailed'), { description: err instanceof Error ? err.message : undefined })
    } finally {
      setBusy(null)
    }
  }

  // No question today (or it's done): the weekly look back, if there is one
  if (!question || (question.lesson && question.lesson.status === 'discarded') || (question.status === 'skipped')) {
    if (!look) return null
    const monday = new Date(`${look.week}T12:00:00`)
    const dismiss = () => {
      void window.electronAPI.dismissWeekLookBack(look.week).catch(() => {})
      setLook(null)
    }
    return (
      <Ticket
        label={t('home.checkIn.label')}
        tag={t('home.checkIn.tagLookBack')}
        stubTop={new Intl.DateTimeFormat(i18n.resolvedLanguage, { month: 'short' }).format(monday)}
        stubBig={String(monday.getDate())}
        headingId={headingId}
      >
        <h2 id={headingId} className="font-serif text-title text-foreground">
          {look.lessons.length > 0 ? t('home.lookBack.title', { count: look.lessons.length }) : t('home.lookBack.titleNone')}
        </h2>
        {look.lessons.length > 0 && (
          <ul className="flex flex-col gap-1">
            {look.lessons.map(l => (
              <li key={`${l.day}-${l.text}`} className="text-copy text-foreground">
                {l.text}
                <span className="text-label text-secondary"> · {l.scope === 'project' ? t('home.lookBack.fromProject', { name: l.sessionName }) : t('home.lookBack.everywhere')}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-label text-secondary">{t('home.lookBack.summary', { answered: look.answered, skipped: look.skipped })}</span>
          <button type="button" className={cn(choice, 'ml-auto')} onClick={dismiss}>{t('home.lookBack.dismiss')}</button>
        </div>
      </Ticket>
    )
  }

  const chatRoute = routes.view.allSessions(question.moment.sessionId)
  const tag = question.lesson?.status === 'saved' || saved
    ? t('home.checkIn.tagSaved')
    : question.lesson?.status === 'proposed'
      ? t('home.checkIn.tagLesson')
      : t('home.checkIn.tagQuestion', { name: question.moment.sessionName })
  const openChat = (
    <a href={`#${chatRoute}`} onClick={e => { e.preventDefault(); navigate(chatRoute) }} className={quiet}>
      {t('home.question.openChat', { name: question.moment.sessionName })}
    </a>
  )

  if (saved || question.lesson?.status === 'saved') {
    return (
      <Ticket label={t('home.checkIn.label')} tag={tag} stubTop={weekday} stubBig={dayNumber} headingId={headingId}>
        <h2 id={headingId} className="font-serif text-title text-foreground">{t('home.question.savedTitle')}</h2>
        <p role="status" className="text-copy text-foreground">“{question.lesson?.text}”</p>
        <p className="text-label text-secondary">
          {question.lesson?.scope === 'project' ? t('home.question.savedProject') : t('home.question.savedEverywhere')}
        </p>
      </Ticket>
    )
  }

  // Answered: the drafted lesson, to keep, edit or throw away
  if (question.status === 'answered' && question.lesson?.status === 'proposed') {
    return (
      <Ticket label={t('home.checkIn.label')} tag={tag} stubTop={weekday} stubBig={dayNumber} headingId={headingId}>
        <h2 id={headingId} className="font-serif text-title text-foreground">{t('home.question.lessonTitle')}</h2>
        <label htmlFor={lessonId} className="sr-only">{t('home.question.lessonLabel')}</label>
        <textarea
          id={lessonId}
          value={lesson}
          onChange={e => setLesson(e.target.value)}
          rows={2}
          maxLength={240}
          className="resize-none rounded-lg border border-[color-mix(in_oklab,var(--foreground)_18%,transparent)] bg-background/70 px-3 py-2 text-copy text-foreground outline-none focus-visible:ring-2 focus-visible:ring-focus"
        />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {question.moment.projectId ? (
            <fieldset className="flex flex-wrap items-center gap-x-4">
              <legend className="sr-only">{t('home.question.useIn')}</legend>
              <span aria-hidden className="text-label text-secondary">{t('home.question.useIn')}</span>
              {(['project', 'everywhere'] as const).map(s => (
                <label key={s} className="inline-flex min-h-9 items-center gap-2 text-label text-foreground">
                  <input type="radio" name={`${lessonId}-scope`} checked={scope === s} onChange={() => setScope(s)} className="size-4 accent-[var(--accent-solid)]" />
                  {s === 'project' ? t('home.question.scopeProject') : t('home.question.scopeEverywhere')}
                </label>
              ))}
            </fieldset>
          ) : (
            <span className="text-label text-secondary">{t('home.question.allChatsNote')}</span>
          )}
          <span className="ml-auto flex items-center gap-2">
            <button type="button" className={quiet} disabled={busy !== null} onClick={async () => {
              await window.electronAPI.discardLesson(day).catch(() => null)
              setQuestion(null)
            }}>{t('home.question.discard')}</button>
            <button type="button" className={primary} disabled={busy !== null || !lesson.trim()} onClick={() => void save()}>{t('home.question.save')}</button>
          </span>
        </div>
      </Ticket>
    )
  }

  return (
    <Ticket label={t('home.checkIn.label')} tag={tag} stubTop={weekday} stubBig={dayNumber} headingId={headingId}>
      <h2 id={headingId} className="sr-only">{t('home.question.title')}</h2>
      <p className="font-serif text-title text-foreground text-pretty">{question.question}</p>
      {!writing ? (
        <div className="flex flex-wrap items-center gap-2">
          {question.choices.map(c => (
            <button key={c} type="button" className={choice} disabled={busy !== null} onClick={() => void send(c)}>{c}</button>
          ))}
          <button type="button" className={choice} disabled={busy !== null} onClick={() => setWriting(true)}>{t('home.checkIn.ownWords')}</button>
        </div>
      ) : (
        <form onSubmit={e => { e.preventDefault(); void send(answer) }} className="flex flex-wrap items-center gap-2">
          <label htmlFor={answerId} className="sr-only">{t('home.question.ownAnswer')}</label>
          <input
            id={answerId}
            value={answer}
            onChange={e => setAnswer(e.target.value)}
            autoFocus
            autoComplete="off"
            placeholder={t('home.checkIn.placeholder')}
            className="h-10 min-w-0 flex-1 rounded-full border border-[color-mix(in_oklab,var(--foreground)_18%,transparent)] bg-background/70 px-4 text-copy text-foreground placeholder:text-secondary outline-none focus-visible:ring-2 focus-visible:ring-focus"
          />
          <button type="submit" className={primary} disabled={busy !== null || !answer.trim()}>{t('home.question.send')}</button>
        </form>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {busy === 'answer' ? <span role="status" className="text-label text-secondary">{t('home.question.writingLesson')}</span> : openChat}
        <button type="button" className={cn(quiet, 'ml-auto')} disabled={busy !== null} onClick={async () => {
          await window.electronAPI.skipQuestion(day).catch(() => null)
          setQuestion(null)
        }}>{t('home.checkIn.notToday')}</button>
      </div>
    </Ticket>
  )
}

export function CheckIn() {
  const [open, setOpen] = React.useState(false)
  const value = React.useMemo(() => ({ open, setOpen }), [open])
  return (
    <OpenContext.Provider value={value}>
      <CheckInInner />
    </OpenContext.Provider>
  )
}
