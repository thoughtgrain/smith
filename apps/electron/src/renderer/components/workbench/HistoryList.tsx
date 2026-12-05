/**
 * The project's history, in the left rail beside Layers: every ask-bar turn I kept (or kept and
 * reverted), newest first. Opening one shows its diff and checks in the proposal panel, where it
 * can be reverted. Under it, the orphaned tray: history entries for the open file whose layer
 * Workbench can no longer find (it was removed, or several layers fit). Each can be attached to the
 * selected layer by hand.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import { layerName, type IRNode, type ResolvedAnchor, type WorkbenchTurn } from '@craft-agent/workbench/canvas'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface Props {
  history: WorkbenchTurn[]
  shownId: string | null
  onShow: (turnId: string) => void
  /** The open file's anchors that found no layer, or several */
  lost: ResolvedAnchor[]
  /** The selected layer, the target for "Attach here" */
  node: IRNode | null
  onReattach: (anchor: ResolvedAnchor) => void
}

function when(ms: number, locale: string | undefined): string {
  return new Date(ms).toLocaleString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export function HistoryList({ history, shownId, onShow, lost, node, onReattach }: Props) {
  const { t, i18n } = useTranslation()
  const byId = React.useMemo(() => new Map(history.map(h => [h.id, h])), [history])

  return (
    <div className="flex flex-col gap-3 pb-3">
      {history.length === 0 ? (
        <p className="px-3 pt-2 text-caption text-tertiary">{t('workbench.history.empty')}</p>
      ) : (
        <ol className="flex flex-col" aria-label={t('workbench.history.label')}>
          {history.map(turn => (
            <li key={turn.id}>
              <button
                type="button"
                onClick={() => onShow(turn.id)}
                aria-current={turn.id === shownId ? 'true' : undefined}
                className={cn(
                  'flex w-full flex-col items-start gap-0.5 px-3 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus',
                  turn.id === shownId ? 'bg-fill-selected' : 'hover:bg-fill-hover',
                )}
              >
                <span className={cn('line-clamp-2 text-label', turn.status === 'reverted' && 'text-secondary line-through decoration-tertiary')}>{turn.text}</span>
                <span className="text-caption text-tertiary">
                  {when(turn.keptAt ?? turn.createdAt, i18n.resolvedLanguage)}
                  {' · '}
                  {t(`workbench.turn.status.${turn.status}`)}
                  {' · '}
                  {t('workbench.history.files', { count: turn.changes.length })}
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}

      {lost.length > 0 && (
        <section aria-labelledby="wb-lost" className="mx-3 rounded-md border border-dashed border-strong p-2">
          <h3 id="wb-lost" className="flex items-center gap-1.5 text-label-sm font-semibold text-secondary">
            <Glyph name="unlink" className="size-3.5" /> {t('workbench.history.lost')}
          </h3>
          <p className="mt-0.5 text-caption text-tertiary">{t('workbench.history.lostHint')}</p>
          <ul className="mt-1.5 flex flex-col gap-1.5">
            {lost.map(a => (
              <li key={`${a.turnId}-${a.index}`} className="text-caption">
                <p className="text-foreground">
                  <span className="font-mono">&lt;{a.tag}&gt;</span>{a.text && <span className="text-secondary"> {a.text.slice(0, 40)}</span>}
                </p>
                <p className="text-tertiary">
                  {t(a.state === 'ambiguous' ? 'workbench.history.ambiguous' : 'workbench.history.orphaned')}
                  {' · '}{byId.get(a.turnId)?.text.slice(0, 40)}
                </p>
                <Button
                  size="sm"
                  variant="ghost"
                  className="mt-0.5 -ml-2"
                  disabled={!node}
                  onClick={() => onReattach(a)}
                >
                  {node ? t('workbench.history.attachTo', { name: layerName(node) }) : t('workbench.history.selectToAttach')}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
