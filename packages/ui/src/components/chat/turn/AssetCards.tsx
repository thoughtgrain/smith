/**
 * Cards for what a turn made in Smith's apps (see assets.ts), shown under the answer. Each card is
 * one button whose accessible name says what opens and where ("Open Onboarding v2 in Draw"), so a
 * screen reader user hears the same thing a sighted user reads off the card. The kind is spelled
 * out in text next to its glyph, never carried by the icon alone.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '../../icons/Glyph'
import type { TurnAsset, TurnAssetKind } from './assets'

const GLYPH: Record<TurnAssetKind, 'pen-nib' | 'window' | 'pen'> = {
  drawing: 'pen-nib',
  page: 'window',
  draft: 'pen',
}

const KIND_KEY: Record<TurnAssetKind, string> = {
  drawing: 'chat.asset.kind.drawing',
  page: 'chat.asset.kind.page',
  draft: 'chat.asset.kind.draft',
}

/** The app's own name, as the sidebar shows it */
const APP_KEY: Record<TurnAssetKind, string> = {
  drawing: 'sidebar.draw',
  page: 'sidebar.pages',
  draft: 'sidebar.writing',
}

export interface AssetCardsProps {
  assets: readonly TurnAsset[]
  onOpen: (asset: TurnAsset) => void
}

export function AssetCards({ assets, onOpen }: AssetCardsProps) {
  const { t } = useTranslation()
  if (assets.length === 0) return null
  return (
    <ul className="flex flex-col gap-1.5" aria-label={t('chat.asset.listLabel')}>
      {assets.map(asset => {
        const app = t(APP_KEY[asset.kind])
        return (
          <li key={`${asset.kind}:${asset.id}`}>
            <button
              type="button"
              onClick={() => onOpen(asset)}
              aria-label={t('chat.asset.open', { name: asset.name, app })}
              className="group flex w-full max-w-md items-center gap-3 rounded-lg border border-subtle bg-raised px-3 py-2 text-left outline-none transition-colors duration-100 hover:bg-fill-hover focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-md bg-foreground/5 text-secondary">
                <Glyph name={GLYPH[asset.kind]} size={16} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col" aria-hidden="true">
                <span className="truncate text-label font-medium text-foreground">{asset.name}</span>
                <span className="truncate text-label-sm text-tertiary">{t(KIND_KEY[asset.kind])}</span>
              </span>
              <span aria-hidden="true" className="flex shrink-0 items-center gap-1 text-label-sm text-secondary group-hover:text-foreground">
                {t('chat.asset.openIn', { app })}
                <Glyph name="arrow-right" size={12} />
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
