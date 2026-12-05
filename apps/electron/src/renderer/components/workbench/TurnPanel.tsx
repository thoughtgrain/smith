/**
 * The ask bar's turn as a proposal: what I asked, where it runs (its chat), what it changed with
 * each file's diff, and the checks those changes went through. Then Keep or Skip. Skip puts back
 * only files still as the turn left them, and says which it left.
 *
 * Every status is a word as well as a colour, diffs keep their + and − marks, and each file's diff
 * is a native <details>, so the whole panel works from the keyboard and reads in order.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import type { CheckResult, TurnChange, WorkbenchTurn } from '@craft-agent/workbench/canvas'
import { useNavigation } from '@/contexts/NavigationContext'
import { routes } from '@/lib/navigate'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface Props {
  turn: WorkbenchTurn
  error: string | null
  onKeep: () => void
  onSkip: () => void
  /** Takes a kept turn back out (history) */
  onRevert: () => void
  onDismiss: () => void
}

function DiffLines({ diff }: { diff: string }) {
  // The file headers (---/+++) and the Index line say nothing the summary doesn't
  const lines = diff.replace(/\n+$/, '').split('\n').filter(l => !/^(Index:|={5,}|--- |\+\+\+ )/.test(l))
  return (
    <pre className="max-h-72 overflow-auto rounded-sm bg-foreground-5 py-1 font-mono text-[11.5px] leading-[1.5]">
      {lines.map((line, i) => (
        <span
          key={i}
          className={cn(
            'block whitespace-pre px-2',
            line.startsWith('+') && 'bg-success-tint',
            line.startsWith('-') && 'bg-destructive-tint',
            line.startsWith('@@') && 'text-tertiary',
          )}
        >
          {line || ' '}
        </span>
      ))}
    </pre>
  )
}

function ChangeRow({ change }: { change: TurnChange }) {
  const { t } = useTranslation()
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-2 rounded-sm px-1 py-1 text-label outline-none hover:bg-fill-hover focus-visible:ring-2 focus-visible:ring-focus">
          <Glyph name="chevron-right" className="size-3 shrink-0 text-tertiary transition-transform group-open:rotate-90 motion-reduce:transition-none" />
          <span className="min-w-0 flex-1 truncate font-mono text-label-sm">{change.file}</span>
          <span className="shrink-0 text-caption text-tertiary">{t(`workbench.turn.kind.${change.kind}`)}</span>
          <span className="shrink-0 font-mono text-caption tabular-nums">
            <span className="text-success">+{change.added}</span> <span className="text-destructive">−{change.removed}</span>
          </span>
        </summary>
        <div className="pb-2 pl-5 pt-1">
          <DiffLines diff={change.diff} />
        </div>
      </details>
    </li>
  )
}

const CHECK_GLYPH = { pass: 'check-circle', fail: 'x-circle', skipped: 'circle-dashed' } as const satisfies Record<CheckResult['status'], string>

function CheckRow({ check }: { check: CheckResult }) {
  const { t } = useTranslation()
  return (
    <li className="text-caption">
      <div className="flex items-start gap-2">
        <Glyph
          name={CHECK_GLYPH[check.status]}
          className={cn('mt-px size-3.5 shrink-0', check.status === 'pass' ? 'text-success' : check.status === 'fail' ? 'text-destructive' : 'text-tertiary')}
        />
        <span className="flex-1">
          <span className="font-medium text-foreground">{t(`workbench.turn.check.${check.id}`)}</span>
          {': '}
          <span className="text-secondary">{t(`workbench.turn.checkStatus.${check.status}`)}</span>
          {check.note && <span className="text-tertiary">. {check.note}</span>}
        </span>
      </div>
      {check.problems.length > 0 && (
        <ul className="ml-5.5 mt-1 flex flex-col gap-0.5">
          {check.problems.slice(0, 12).map((p, i) => (
            <li key={i} className="text-secondary">
              <span className="font-mono text-label-sm">{p.file}{p.line ? `:${p.line}` : ''}</span> {p.message}
            </li>
          ))}
          {check.problems.length > 12 && <li className="text-tertiary">{t('workbench.turn.moreProblems', { count: check.problems.length - 12 })}</li>}
        </ul>
      )}
    </li>
  )
}

export function TurnPanel({ turn, error, onKeep, onSkip, onRevert, onDismiss }: Props) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const [confirmSkip, setConfirmSkip] = React.useState(false)
  const [confirmRevert, setConfirmRevert] = React.useState(false)
  React.useEffect(() => { setConfirmSkip(false); setConfirmRevert(false) }, [turn.id, turn.status])

  const added = turn.changes.reduce((n, c) => n + c.added, 0)
  const removed = turn.changes.reduce((n, c) => n + c.removed, 0)
  const failing = turn.checks.filter(c => c.status === 'fail').length
  const working = turn.status === 'running' || turn.status === 'checking'

  return (
    <section
      aria-label={t('workbench.turn.label')}
      className="flex max-h-[45%] min-h-0 shrink-0 flex-col border-t border-subtle bg-raised"
    >
      <header className="flex items-center gap-2 px-3 pb-1.5 pt-2.5">
        <span
          className={cn(
            'shrink-0 rounded-sm px-1.5 py-px text-label-sm font-medium',
            turn.status === 'ready' ? 'bg-info-tint text-info'
              : turn.status === 'failed' ? 'bg-destructive-tint text-destructive' : 'bg-foreground-5 text-secondary',
          )}
        >
          {working && <Glyph name="spinner" className="mr-1 inline size-3 animate-spin motion-reduce:animate-none" />}
          {t(`workbench.turn.status.${turn.status}`)}
        </span>
        <p className="min-w-0 flex-1 truncate text-label" title={turn.text}>{turn.text}</p>
        <Button size="sm" variant="ghost" onClick={() => navigate(routes.view.allSessions(turn.sessionId))}>
          <Glyph name="chat" className="size-3.5" /> {t('workbench.turn.openChat')}
        </Button>
        {!working && turn.status !== 'ready' && (
          <Button size="sm" variant="ghost" onClick={onDismiss}>{t('workbench.queue.dismiss')}</Button>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-2" aria-live="polite">
        {working && (
          <p className="text-caption text-secondary">
            {turn.status === 'running' ? t('workbench.turn.runningDetail') : t('workbench.turn.checkingDetail')}
          </p>
        )}
        {turn.message && <p role={turn.status === 'failed' ? 'alert' : undefined} className="text-caption text-secondary">{turn.message}</p>}
        {error && <p role="alert" className="text-caption text-destructive">{error}</p>}

        {(turn.status === 'ready' || turn.status === 'kept' || turn.status === 'skipped' || turn.status === 'reverted') && (
          <>
            {turn.checks.length > 0 && (
              <>
                <h3 className="mt-1 text-label-sm font-semibold text-secondary">
                  {t('workbench.turn.checks')}
                  {failing > 0 && <span className="font-normal text-destructive"> · {t('workbench.turn.failing', { count: failing })}</span>}
                </h3>
                <ul className="mb-2.5 mt-1 flex flex-col gap-1.5">{turn.checks.map(c => <CheckRow key={c.id} check={c} />)}</ul>
              </>
            )}
            <h3 className="mt-1 text-label-sm font-semibold text-secondary">
              {turn.changes.length === 0
                ? t('workbench.turn.noChanges')
                : t('workbench.turn.summary', { count: turn.changes.length, added, removed })}
            </h3>
            {turn.changes.length > 0 && <ul className="mt-1 flex flex-col">{turn.changes.map(c => <ChangeRow key={c.file} change={c} />)}</ul>}
            {turn.status === 'reverted' && turn.restored && (
              <p className="mt-2 text-caption text-secondary">{t('workbench.history.revertedFiles', { count: turn.restored.length })}</p>
            )}
            {turn.status === 'skipped' && turn.restored && (
              <p className="mt-2 text-caption text-secondary">{t('workbench.turn.restored', { count: turn.restored.length })}</p>
            )}
          </>
        )}
      </div>

      {turn.status === 'kept' && (
        <footer className="flex items-center gap-2 border-t border-subtle px-3 py-2">
          <p className="flex-1 text-caption text-tertiary">
            {confirmRevert ? t('workbench.history.revertConfirm') : t('workbench.history.revertHint')}
          </p>
          {confirmRevert ? (
            <>
              <Button size="sm" variant="ghost" onClick={() => setConfirmRevert(false)}>{t('common.cancel')}</Button>
              <Button size="sm" variant="danger" onClick={onRevert}>
                <Glyph name="undo" className="size-3.5" /> {t('workbench.history.revertNow')}
              </Button>
            </>
          ) : (
            <Button size="sm" variant="ghost" disabled={turn.changes.length === 0} onClick={() => setConfirmRevert(true)}>
              <Glyph name="undo" className="size-3.5" /> {t('workbench.history.revert')}
            </Button>
          )}
        </footer>
      )}

      {turn.status === 'ready' && (
        <footer className="flex items-center gap-2 border-t border-subtle px-3 py-2">
          <p className="flex-1 text-caption text-tertiary">
            {confirmSkip ? t('workbench.turn.skipConfirm', { count: turn.changes.length }) : t('workbench.turn.decide')}
          </p>
          {confirmSkip ? (
            <>
              <Button size="sm" variant="ghost" onClick={() => setConfirmSkip(false)}>{t('common.cancel')}</Button>
              <Button size="sm" variant="danger" onClick={onSkip}>
                <Glyph name="undo" className="size-3.5" /> {t('workbench.turn.skipNow')}
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="ghost" disabled={turn.changes.length === 0} onClick={() => setConfirmSkip(true)}>
                <Glyph name="undo" className="size-3.5" /> {t('workbench.turn.skip')}
              </Button>
              <Button size="sm" onClick={onKeep}>
                <Glyph name="check" className="size-3.5" /> {t('workbench.turn.keep')}
              </Button>
            </>
          )}
        </footer>
      )}
    </section>
  )
}
