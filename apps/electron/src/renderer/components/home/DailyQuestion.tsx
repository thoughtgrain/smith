/**
 * Home's daily question and the weekly look back (learning/types.ts).
 *
 * The question names one real moment from recent chats. You tap a likely answer or write your
 * own; Smith drafts a one-line lesson from it, and nothing is kept until you save that lesson
 * (for the chat's project, or for all chats). Skipping hides it until tomorrow.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { DailyQuestion as Question, LessonScope, WeekLookBack } from '@smith/shared/learning/types'
import { localDay } from '@smith/shared/learning/week'
import { cn } from '@/lib/utils'
import { routes } from '@/lib/navigate'
import { useNavigation } from '@/contexts/NavigationContext'

/** While the local model writes the question, Home asks again this often, this many times. */
const POLL_MS = 15_000
const POLL_TRIES = 16

const button = 'inline-flex h-9 items-center rounded-full px-3.5 text-label font-medium outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-60'
const primary = cn(button, 'bg-accent-solid text-on-accent')
const quiet = cn(button, 'border border-subtle bg-background/70 text-foreground hover:bg-foreground/5')

export function DailyQuestionCard({ className }: { className: string }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const day = React.useMemo(() => localDay(new Date()), [])
  const [question, setQuestion] = React.useState<Question | null>(null)
  const [answer, setAnswer] = React.useState('')
  const [lesson, setLesson] = React.useState('')
  const [scope, setScope] = React.useState<LessonScope>('everywhere')
  const [busy, setBusy] = React.useState<null | 'answer' | 'save'>(null)
  const [saved, setSaved] = React.useState(false)
  const headingId = React.useId()
  const answerId = React.useId()
  const lessonId = React.useId()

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
        console.warn('[Home] daily question unavailable:', err)
      }
    }
    void ask()
    return () => { live = false; window.clearTimeout(timer) }
  }, [day])

  if (!question) return null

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

  const discard = async () => {
    await window.electronAPI.discardLesson(day).catch(() => null)
    setQuestion(null)
  }

  const skip = async () => {
    await window.electronAPI.skipQuestion(day).catch(() => null)
    setQuestion(null)
  }

  const chatRoute = routes.view.allSessions(question.moment.sessionId)
  const chatLink = (
    <a
      href={`#${chatRoute}`}
      onClick={e => { e.preventDefault(); navigate(chatRoute) }}
      className="rounded-sm text-label font-medium text-foreground underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-focus"
    >
      {t('home.question.openChat', { name: question.moment.sessionName })}
    </a>
  )

  if (saved || question.lesson?.status === 'saved') {
    return (
      <section aria-labelledby={headingId} className={cn(className, 'px-5 py-4')}>
        <h2 id={headingId} className="text-label-lg font-semibold text-foreground">{t('home.question.savedTitle')}</h2>
        <p role="status" className="mt-1 text-label text-secondary">
          {question.lesson?.scope === 'project' ? t('home.question.savedProject') : t('home.question.savedEverywhere')}
        </p>
      </section>
    )
  }

  // Answered: the drafted lesson, to keep, edit or throw away
  if (question.status === 'answered' && question.lesson?.status === 'proposed') {
    return (
      <section aria-labelledby={headingId} className={cn(className, 'flex flex-col gap-3 px-5 py-4')}>
        <h2 id={headingId} className="text-label-lg font-semibold text-foreground">{t('home.question.lessonTitle')}</h2>
        <div className="flex flex-col gap-1">
          <label htmlFor={lessonId} className="text-label font-medium text-foreground">{t('home.question.lessonLabel')}</label>
          <textarea
            id={lessonId}
            value={lesson}
            onChange={e => setLesson(e.target.value)}
            rows={2}
            maxLength={240}
            className="resize-none rounded-lg border border-subtle bg-background px-3 py-2 text-copy text-foreground outline-none focus-visible:ring-2 focus-visible:ring-focus"
          />
        </div>
        {question.moment.projectId ? (
          <fieldset className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <legend className="mb-1 text-label font-medium text-foreground">{t('home.question.useIn')}</legend>
            <label className="inline-flex min-h-9 items-center gap-2 text-label text-foreground">
              <input type="radio" name={`${lessonId}-scope`} checked={scope === 'project'} onChange={() => setScope('project')} className="size-4 accent-[var(--accent-solid)]" />
              {t('home.question.scopeProject')}
            </label>
            <label className="inline-flex min-h-9 items-center gap-2 text-label text-foreground">
              <input type="radio" name={`${lessonId}-scope`} checked={scope === 'everywhere'} onChange={() => setScope('everywhere')} className="size-4 accent-[var(--accent-solid)]" />
              {t('home.question.scopeEverywhere')}
            </label>
          </fieldset>
        ) : (
          <p className="text-label text-secondary">{t('home.question.allChatsNote')}</p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={primary} disabled={busy !== null || !lesson.trim()} onClick={() => void save()}>{t('home.question.save')}</button>
          <button type="button" className={quiet} disabled={busy !== null} onClick={() => void discard()}>{t('home.question.discard')}</button>
          <span className="ml-auto">{chatLink}</span>
        </div>
      </section>
    )
  }

  return (
    <section aria-labelledby={headingId} className={cn(className, 'flex flex-col gap-3 px-5 py-4')}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={headingId} className="text-label-lg font-semibold text-foreground">{t('home.question.title')}</h2>
        {chatLink}
      </div>
      <p className="font-serif text-title text-foreground text-pretty">{question.question}</p>
      {question.choices.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={t('home.question.choices')}>
          {question.choices.map(choice => (
            <li key={choice}>
              <button type="button" className={quiet} disabled={busy !== null} onClick={() => void send(choice)}>{choice}</button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={e => { e.preventDefault(); void send(answer) }} className="flex flex-col gap-1">
        <label htmlFor={answerId} className="text-label font-medium text-foreground">{t('home.question.ownAnswer')}</label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            id={answerId}
            type="text"
            value={answer}
            onChange={e => setAnswer(e.target.value)}
            autoComplete="off"
            className="h-10 min-w-0 flex-1 rounded-lg border border-subtle bg-background px-3 text-copy text-foreground placeholder:text-secondary outline-none focus-visible:ring-2 focus-visible:ring-focus"
          />
          <button type="submit" className={primary} disabled={busy !== null || !answer.trim()}>{t('home.question.send')}</button>
          <button type="button" className={quiet} disabled={busy !== null} onClick={() => void skip()}>{t('home.question.skip')}</button>
        </div>
      </form>
      {busy === 'answer' && <p role="status" className="text-label text-secondary">{t('home.question.writingLesson')}</p>}
    </section>
  )
}

export function WeekLookBackCard({ className }: { className: string }) {
  const { t } = useTranslation()
  const [look, setLook] = React.useState<WeekLookBack | null>(null)
  const headingId = React.useId()

  React.useEffect(() => {
    let live = true
    window.electronAPI.getWeekLookBack(localDay(new Date()))
      .then(l => { if (live) setLook(l) })
      .catch(() => {})
    return () => { live = false }
  }, [])

  if (!look) return null

  const dismiss = () => {
    void window.electronAPI.dismissWeekLookBack(look.week).catch(() => {})
    setLook(null)
  }

  return (
    <section aria-labelledby={headingId} className={cn(className, 'flex flex-col gap-2 px-5 py-4')}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={headingId} className="text-label-lg font-semibold text-foreground">
          {look.lessons.length > 0 ? t('home.lookBack.title', { count: look.lessons.length }) : t('home.lookBack.titleNone')}
        </h2>
        <button type="button" className={quiet} onClick={dismiss}>{t('home.lookBack.dismiss')}</button>
      </div>
      {look.lessons.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {look.lessons.map(l => (
            <li key={`${l.day}-${l.text}`} className="text-copy text-foreground">
              {l.text}
              <span className="text-label text-secondary"> · {l.scope === 'project' ? t('home.lookBack.fromProject', { name: l.sessionName }) : t('home.lookBack.everywhere')}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-label text-secondary">{t('home.lookBack.summary', { answered: look.answered, skipped: look.skipped })}</p>
    </section>
  )
}
