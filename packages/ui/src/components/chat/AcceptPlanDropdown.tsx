import { Glyph } from '../icons/Glyph'
import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown } from '../icons/lucide-compat.generated'
import { cn } from '../../lib/utils'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  StyledDropdownMenuContent,
  StyledDropdownMenuItem,
} from '../ui/StyledDropdown'

/**
 * AcceptPlanDropdown — Accept-Plan trigger with two options.
 *
 * Uses Radix `DropdownMenu` so positioning is handled by Floating UI (correct
 * under `@container/*` ancestors, transformed parents, and inside scroll
 * containers — issues that bit a previous hand-rolled `position: fixed` portal
 * in WebUI mobile / auto-compact).
 *
 * Options:
 *  - "Accept" — execute the plan immediately
 *  - "Accept & Compact" — summarize conversation first, then execute (useful
 *    when context is running low after a long planning session)
 */

interface AcceptPlanDropdownProps {
  /** Callback when user selects "Accept" (execute immediately) */
  onAccept: () => void
  /** Callback when user selects "Accept & Compact" (compact first, then execute) */
  onAcceptWithCompact: () => void
  /** Trigger label */
  acceptLabel?: string
  /** Primary dropdown option label */
  acceptOptionLabel?: string
  /** Additional className for the trigger button */
  className?: string
}

export function AcceptPlanDropdown({
  onAccept,
  onAcceptWithCompact,
  acceptLabel,
  acceptOptionLabel,
  className,
}: AcceptPlanDropdownProps) {
  const { t } = useTranslation()
  const effectiveAcceptLabel = acceptLabel ?? t('plan.acceptPlan')
  const effectiveAcceptOptionLabel = acceptOptionLabel ?? t('plan.accept')

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            // The one primary treatment (spec D5): solid accent, solved label color, press scale
            'group/accept motion-press state-overlay inline-flex h-control shrink-0 items-center gap-1.5 rounded-md pl-2.5 pr-2',
            'bg-accent-solid text-label font-medium text-on-accent select-none',
            className,
          )}
        >
          <Glyph name="send" size={14} />
          <span>{effectiveAcceptLabel}</span>
          <ChevronDown className="size-3.5 transition-transform duration-fast ease-out group-data-[state=open]/accept:rotate-180" />
        </button>
      </DropdownMenuTrigger>

      <StyledDropdownMenuContent align="end" minWidth="min-w-64" sideOffset={6}>
        <StyledDropdownMenuItem onSelect={() => onAccept()} className="items-start py-2">
          <div className="flex flex-col gap-0.5">
            <span className="text-label">{effectiveAcceptOptionLabel}</span>
            <span className="max-w-[220px] whitespace-normal text-label-sm text-tertiary">
              {t('plan.executeImmediately')}
            </span>
          </div>
        </StyledDropdownMenuItem>

        <StyledDropdownMenuItem onSelect={() => onAcceptWithCompact()} className="items-start py-2">
          <div className="flex flex-col gap-0.5">
            <span className="text-label">{t('plan.acceptAndCompact')}</span>
            <span className="max-w-[220px] whitespace-normal text-label-sm text-tertiary">
              {t('plan.worksForComplex')}
            </span>
          </div>
        </StyledDropdownMenuItem>
      </StyledDropdownMenuContent>
    </DropdownMenu>
  )
}
