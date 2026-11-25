/**
 * The chat header's Share button: publish the session to the web viewer, or manage the published
 * link. Side effects come from `useSessionMenuActions`, shared with the session menus.
 */

import { useTranslation } from 'react-i18next'
import { Copy, Globe, Info, Link2Off, RefreshCw } from '@craft-agent/ui/glyphs'
import { Glyph } from '@craft-agent/ui'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  StyledDropdownMenuContent,
  StyledDropdownMenuItem,
  StyledDropdownMenuSeparator,
} from '@/components/ui/styled-dropdown'
import { PanelHeaderCenterButton } from '@/components/ui/PanelHeaderCenterButton'
import { useSessionMenuActions } from '@/hooks/useSessionMenuActions'
import type { SessionMeta } from '@/atoms/sessions'

const SHARING_DOCS_URL = 'https://thecraftagents.com/docs/go-further/sharing'


export function ChatShareMenu({ item }: { item: SessionMeta }) {
  const { t } = useTranslation()
  const actions = useSessionMenuActions({ item })
  const isShared = !!item.sharedUrl
  const openDocs = () => window.electronAPI.openUrl(SHARING_DOCS_URL)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <PanelHeaderCenterButton
          aria-label={isShared ? t('sessionMenu.shared') : t('sessionMenu.share')}
          icon={isShared
            // Shared reads as a broadcast, not only as the accent colour
            ? <Glyph name="broadcast" size={16} />
            : <Glyph name="share" size={16} />}
          className={isShared ? 'text-accent' : undefined}
        />
      </DropdownMenuTrigger>
      <StyledDropdownMenuContent align="end" sideOffset={8}>
        {isShared ? (
          <>
            <StyledDropdownMenuItem onClick={actions.openSharedInBrowser}>
              <Globe className="h-3.5 w-3.5" />
              <span className="flex-1">{t('sessionMenu.openInBrowser')}</span>
            </StyledDropdownMenuItem>
            <StyledDropdownMenuItem onClick={actions.copySharedLink}>
              <Copy className="h-3.5 w-3.5" />
              <span className="flex-1">{t('sessionMenu.copyLink')}</span>
            </StyledDropdownMenuItem>
            <StyledDropdownMenuItem onClick={actions.updateShare}>
              <RefreshCw className="h-3.5 w-3.5" />
              <span className="flex-1">{t('sessionMenu.updateShare')}</span>
            </StyledDropdownMenuItem>
            <StyledDropdownMenuSeparator />
            <StyledDropdownMenuItem onClick={actions.revokeShare} variant="destructive">
              <Link2Off className="h-3.5 w-3.5" />
              <span className="flex-1">{t('sessionMenu.stopSharing')}</span>
            </StyledDropdownMenuItem>
          </>
        ) : (
          <StyledDropdownMenuItem onClick={actions.share}>
            <Glyph name="share" size={14} />
            <span className="flex-1">{t('chat.shareOnline')}</span>
          </StyledDropdownMenuItem>
        )}
        <StyledDropdownMenuSeparator />
        <StyledDropdownMenuItem onClick={openDocs}>
          <Info className="h-3.5 w-3.5" />
          <span className="flex-1">{t('chat.learnMore')}</span>
        </StyledDropdownMenuItem>
      </StyledDropdownMenuContent>
    </DropdownMenu>
  )
}
