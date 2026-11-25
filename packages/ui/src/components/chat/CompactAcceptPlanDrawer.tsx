import { Glyph } from '../icons/Glyph'
import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown } from '../icons/lucide-compat.generated'
import {
  Drawer,
  DrawerTrigger,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerClose,
} from '../ui/drawer'
import { cn } from '../../lib/utils'

/**
 * CompactAcceptPlanDrawer — drawer-based Accept-Plan picker for compact /
 * mobile contexts.
 *
 * Same UX shape as `CompactPermissionModeSelector` / `CompactModelSelector` in
 * apps/electron: a slim trigger button opens a bottom-sheet (`vaul` drawer)
 * with the two acceptance options as full-width tap targets. Used by
 * `TurnCard`'s compact footer (WebUI mobile / auto-compact / EditPopover).
 *
 * Desktop and non-compact contexts keep using `AcceptPlanDropdown`
 * (Radix dropdown menu).
 */

interface CompactAcceptPlanDrawerProps {
  /** Callback when user selects "Accept" (execute immediately) */
  onAccept: () => void
  /** Callback when user selects "Accept & Compact" (compact first, then execute) */
  onAcceptWithCompact: () => void
  /** Trigger label */
  acceptLabel?: string
  /** Primary drawer option label */
  acceptOptionLabel?: string
  /** Additional className for the trigger button */
  className?: string
}

export function CompactAcceptPlanDrawer({
  onAccept,
  onAcceptWithCompact,
  acceptLabel,
  acceptOptionLabel,
  className,
}: CompactAcceptPlanDrawerProps) {
  const { t } = useTranslation()
  const [open, setOpen] = React.useState(false)

  const effectiveAcceptLabel = acceptLabel ?? t('plan.acceptPlan')
  const effectiveAcceptOptionLabel = acceptOptionLabel ?? t('plan.accept')

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger asChild>
        <button
          type="button"
          aria-label={effectiveAcceptLabel}
          className={cn(
            // The one primary treatment (spec D5); 40px touch height like the compact decision buttons
            'group/accept motion-press state-overlay inline-flex h-control-xl shrink-0 items-center gap-1.5 rounded-md pl-3 pr-2.5',
            'bg-accent-solid text-label font-medium text-on-accent select-none',
            className,
          )}
        >
          <Glyph name="send" size={14} />
          <span>{effectiveAcceptLabel}</span>
          <ChevronDown className="size-3.5 transition-transform duration-fast ease-out group-data-[state=open]/accept:rotate-180" />
        </button>
      </DrawerTrigger>

      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>{t('plan.acceptPlan')}</DrawerTitle>
        </DrawerHeader>

        <div className="px-4 pb-6 flex flex-col gap-1">
          <DrawerClose asChild>
            <button
              type="button"
              className="flex min-h-row-touch w-full flex-col items-start gap-0.5 rounded-lg px-3 py-3 text-left transition-colors duration-micro ease-out-subtle hover:bg-fill-hover hover:duration-instant active:bg-fill-pressed"
              onClick={() => onAccept()}
            >
              <span className="text-copy font-medium">{effectiveAcceptOptionLabel}</span>
              <span className="text-label text-tertiary">
                {t('plan.executeImmediately')}
              </span>
            </button>
          </DrawerClose>

          <DrawerClose asChild>
            <button
              type="button"
              className="flex min-h-row-touch w-full flex-col items-start gap-0.5 rounded-lg px-3 py-3 text-left transition-colors duration-micro ease-out-subtle hover:bg-fill-hover hover:duration-instant active:bg-fill-pressed"
              onClick={() => onAcceptWithCompact()}
            >
              <span className="text-copy font-medium">{t('plan.acceptAndCompact')}</span>
              <span className="text-label text-tertiary">
                {t('plan.worksForComplex')}
              </span>
            </button>
          </DrawerClose>
        </div>
      </DrawerContent>
    </Drawer>
  )
}
