/**
 * Home's Fitness panel: the latest day from the iPhone Shortcut's files (fitness/types.ts), with a
 * week of steps. Before any file has arrived it says how to set it up.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import type { FitnessData, FitnessDay } from '@smith/shared/fitness/types'
import { cn } from '@/lib/utils'
import { routes } from '@/lib/navigate'
import { useNavigation } from '@/contexts/NavigationContext'

const WEEK = 7

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function lastWeek(days: FitnessDay[], end: string): { date: string; steps: number | null }[] {
  const [y, m, d] = end.split('-').map(Number)
  const out: { date: string; steps: number | null }[] = []
  for (let i = WEEK - 1; i >= 0; i--) {
    const date = dayKey(new Date(y!, m! - 1, d! - i))
    out.push({ date, steps: days.find(x => x.date === date)?.steps ?? null })
  }
  return out
}

/** The newest value of a field across the days, with its date (weight isn't logged daily). */
function latest<K extends keyof FitnessDay>(days: FitnessDay[], key: K): { value: NonNullable<FitnessDay[K]>; day: FitnessDay } | null {
  for (let i = days.length - 1; i >= 0; i--) {
    const v = days[i]![key]
    if (v !== undefined && v !== null) return { value: v as NonNullable<FitnessDay[K]>, day: days[i]! }
  }
  return null
}

/** The Shortcut's days, reloaded when the window gets focus (a new night's file may have synced). */
export function useFitness(): FitnessData | null {
  const [data, setData] = React.useState<FitnessData | null>(null)
  React.useEffect(() => {
    let live = true
    const load = () => window.electronAPI.getFitness().then(d => { if (live) setData(d) }).catch(() => {})
    void load()
    window.addEventListener('focus', load)
    return () => { live = false; window.removeEventListener('focus', load) }
  }, [])
  return data
}

export function FitnessPanel({ className, data }: { className: string; data: FitnessData | null }) {
  const { t, i18n } = useTranslation()
  const { navigate } = useNavigation()
  const headingId = React.useId()
  const locale = i18n.resolvedLanguage

  if (!data) return null
  const settingsLink = (
    <a
      href={`#${routes.view.settings('fitness')}`}
      onClick={e => { e.preventDefault(); navigate(routes.view.settings('fitness')) }}
      className="rounded-sm text-label font-medium text-foreground underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-focus"
    >
      {data.days.length ? t('home.fitness.settings') : t('home.fitness.setUp')}
    </a>
  )

  if (data.days.length === 0) {
    return (
      <section aria-labelledby={headingId} className={cn(className, 'flex flex-col gap-2 px-5 py-4')}>
        <h2 id={headingId} className="text-label-lg font-semibold text-foreground">{t('home.fitness.title')}</h2>
        <p className="text-label text-secondary">{t('home.fitness.empty')}</p>
        <div>{settingsLink}</div>
      </section>
    )
  }

  const day = data.days[data.days.length - 1]!
  const today = dayKey(new Date())
  const yesterday = dayKey(new Date(Date.now() - 86_400_000))
  const when = day.date === today ? t('todos.due.today') : day.date === yesterday ? t('todos.due.yesterday')
    : new Intl.DateTimeFormat(locale, { weekday: 'long', month: 'short', day: 'numeric' }).format(new Date(`${day.date}T12:00:00`))
  const fmt = (n: number, digits = 0) => n.toLocaleString(locale, { maximumFractionDigits: digits })
  const weight = latest(data.days, 'weight')
  const tiles: { key: string; value: string; label: string }[] = []
  if (day.steps !== undefined) tiles.push({ key: 'steps', value: fmt(day.steps), label: t('home.fitness.steps') })
  if (day.exerciseMinutes !== undefined) tiles.push({ key: 'exercise', value: fmt(day.exerciseMinutes), label: t('home.fitness.exercise') })
  if (day.sleepHours !== undefined) {
    const h = Math.floor(day.sleepHours)
    const m = Math.round((day.sleepHours - h) * 60)
    tiles.push({ key: 'sleep', value: t('home.fitness.sleepValue', { hours: h, minutes: m }), label: t('home.fitness.sleep') })
  }
  if (day.restingHeartRate !== undefined) tiles.push({ key: 'hr', value: fmt(day.restingHeartRate), label: t('home.fitness.restingHeartRate') })
  if (weight) tiles.push({ key: 'weight', value: `${fmt(weight.value as number, 1)}${weight.day.weightUnit ? ` ${weight.day.weightUnit}` : ''}`, label: t('home.fitness.weight') })

  const week = lastWeek(data.days, day.date)
  const max = Math.max(1, ...week.map(w => w.steps ?? 0))
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' })
  const weekSummary = week.map(w => `${weekday.format(new Date(`${w.date}T12:00:00`))} ${w.steps == null ? t('home.fitness.noData') : fmt(w.steps)}`).join(', ')

  return (
    <section aria-labelledby={headingId} className={cn(className, 'flex flex-col gap-3 px-5 pb-4 pt-4')}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={headingId} className="text-label-lg font-semibold text-foreground">
          {t('home.fitness.title')} <span className="font-normal text-secondary">· {when}</span>
        </h2>
        {settingsLink}
      </div>
      {tiles.length > 0 && (
        <ul className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(96px,100%),1fr))]">
          {tiles.map(tile => (
            <li key={tile.key} className="flex flex-col gap-0.5 rounded-xl bg-foreground/[0.04] p-2.5">
              <span className="font-serif text-[1.5rem] leading-tight text-foreground">{tile.value}</span>
              <span className="text-label text-secondary">{tile.label}</span>
            </li>
          ))}
        </ul>
      )}
      {week.some(w => w.steps != null) && (
        <figure className="flex flex-col gap-1">
          <svg role="img" aria-label={t('home.fitness.weekLabel', { days: weekSummary })} viewBox={`0 0 ${WEEK * 20} 44`} className="h-11 w-full" preserveAspectRatio="none">
            {week.map((w, i) => {
              const h = w.steps == null ? 2 : Math.max(2, Math.round((w.steps / max) * 40))
              return <rect key={w.date} x={i * 20 + 3} y={44 - h} width={14} height={h} rx={2} className={w.date === day.date ? 'fill-[var(--accent-solid)]' : 'fill-[color-mix(in_oklab,var(--foreground)_28%,transparent)]'} />
            })}
          </svg>
          <figcaption className="flex justify-between text-label-sm text-secondary" aria-hidden>
            {week.map(w => <span key={w.date} className="w-full text-center">{weekday.format(new Date(`${w.date}T12:00:00`)).slice(0, 2)}</span>)}
          </figcaption>
        </figure>
      )}
      {day.workouts && day.workouts.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-label text-foreground">
          {day.workouts.map((w, i) => (
            <li key={i}>
              {w.type} · {t('home.fitness.minutes', { count: w.minutes })}
              {w.distanceKm !== undefined ? ` · ${fmt(w.distanceKm, 1)} km` : ''}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
