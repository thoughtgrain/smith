import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import { toast } from 'sonner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@smith/ui'
import { cn } from '@/lib/utils'
import { COMPOSER_CHIP } from '@/components/app-shell/input/composer-styles'
import { isQuickAskTarget, useQuickAskTarget } from '@/hooks/useQuickAskTarget'
import { ipcErrorMessage } from '@/lib/ipc-error'

/**
 * Quick Ask's dot and name, as a composer toolbar chip (the label folds away in narrow panels, like
 * the other chips'). A click stops sending here.
 */
export function QuickAskChip({ onStop }: { onStop: () => void }) {
  const { t } = useTranslation()
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onStop}
          aria-label={t('sessionMenu.stopSendingQuickAskHere')}
          className={cn(COMPOSER_CHIP, 'shrink-0 gap-1.5 pl-2 pr-1.5')}
        >
          <span className="size-2 shrink-0 rounded-full bg-accent-solid" />
          <span data-badge-label>Quick Ask</span>
          <X className="size-3" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{t('chat.quickAskTargetHint')}</TooltipContent>
    </Tooltip>
  )
}

/** The chip in the composer of the session Quick Ask sends to; nothing in any other session. */
export function QuickAskComposerChip({ sessionId, workspaceId }: { sessionId?: string; workspaceId?: string }) {
  const { target, setTarget } = useQuickAskTarget()
  if (!isQuickAskTarget(target, workspaceId, sessionId)) return null
  const stop = () => {
    setTarget(null).catch((error: unknown) => toast.error(ipcErrorMessage(error)))
  }
  return <QuickAskChip onStop={stop} />
}
