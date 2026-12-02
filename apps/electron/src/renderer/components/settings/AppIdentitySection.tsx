/**
 * AppIdentitySection: Settings → Appearance → App name and icon (Electron only).
 *
 * The name saves on blur or Enter rather than per keystroke: each save can rewrite and
 * re-sign the installed bundle (main/app-identity.ts), which takes a few seconds.
 * The icon picker is a radio group (arrow keys move and select, like native radios);
 * the selected tile carries a check mark and a thicker ring, so selection never rests
 * on color alone.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Check } from '@craft-agent/ui/glyphs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { SettingsCard } from './SettingsCard'
import { SettingsRow } from './SettingsRow'
import { SettingsSection } from './SettingsSection'
import {
  CUSTOM_ICON_MIN_SIZE,
  type AppIconChoice,
  type AppIdentityState,
  type BundleIdentityState,
} from '../../../shared/app-identity'

/** Literal keys, so the i18n coverage check can see every one. */
const ICON_LABEL_KEYS: Record<AppIconChoice, string> = {
  forge: 'settings.appearance.appIconForge',
  ember: 'settings.appearance.appIconEmber',
  tide: 'settings.appearance.appIconTide',
  moss: 'settings.appearance.appIconMoss',
  paper: 'settings.appearance.appIconPaper',
  custom: 'settings.appearance.appIconCustom',
}

const BUNDLE_STATE_KEYS: Partial<Record<BundleIdentityState, string>> = {
  writing: 'settings.appearance.appIdentityWriting',
  relaunch: 'settings.appearance.appIdentityRelaunch',
  dev: 'settings.appearance.appIdentityDev',
  signed: 'settings.appearance.appIdentitySigned',
  'read-only': 'settings.appearance.appIdentityReadOnly',
  unsupported: 'settings.appearance.appIdentityUnsupported',
}

export function AppIdentitySection() {
  const { t } = useTranslation()
  const api = window.electronAPI?.appIdentity
  const [state, setState] = React.useState<AppIdentityState | null>(null)
  const [draftName, setDraftName] = React.useState('')
  const [iconError, setIconError] = React.useState<string | null>(null)
  const nameId = React.useId()
  const nameDescId = React.useId()
  const iconLabelId = React.useId()

  const adopt = React.useCallback((next: AppIdentityState) => {
    setState(next)
    setDraftName(next.appName)
  }, [])

  React.useEffect(() => {
    if (!api) return
    let live = true
    api.get().then((next) => { if (live) adopt(next) }).catch(() => {})
    const off = api.onChanged((next) => {
      // Keep an unsaved draft while typing; take everything else.
      setState(next)
    })
    return () => { live = false; off() }
  }, [api, adopt])

  const saveName = React.useCallback((name: string) => {
    if (!api || !state || name.trim() === state.appName) return
    api.set({ appName: name }).then(adopt).catch(() => {})
  }, [api, state, adopt])

  const pickIcon = React.useCallback((appIcon: AppIconChoice) => {
    if (!api || !state || appIcon === state.appIcon) return
    setIconError(null)
    api.set({ appIcon }).then(setState).catch(() => {})
  }, [api, state])

  const chooseImage = React.useCallback(() => {
    if (!api) return
    setIconError(null)
    api.chooseIcon().then((result) => {
      if (result.ok) setState(result.state)
      else if (result.reason === 'unreadable') setIconError(t('settings.appearance.appIconUnreadable'))
      else if (result.reason === 'too-small') setIconError(t('settings.appearance.appIconTooSmall', { size: CUSTOM_ICON_MIN_SIZE }))
    }).catch(() => {})
  }, [api, t])

  // Arrow keys move the selection through the radio group, wrapping at the ends.
  const onIconKeyDown = React.useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!state) return
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const ids = state.icons.map((icon) => icon.id)
    const at = Math.max(0, ids.indexOf(state.appIcon))
    const next = ids[(at + step + ids.length) % ids.length]
    if (!next) return
    pickIcon(next)
    const group = event.currentTarget
    requestAnimationFrame(() => {
      group.querySelector<HTMLButtonElement>(`[data-icon-id="${next}"]`)?.focus()
    })
  }, [state, pickIcon])

  // Web UI and older preloads: the section only exists where the main process can act on it.
  if (!api || !state) return null

  const stateKey = BUNDLE_STATE_KEYS[state.bundleState]
  const renamed = state.appName !== state.builtName

  return (
    <SettingsSection title={t('settings.appearance.appIdentity')} description={t('settings.appearance.appIdentityDesc')}>
      <SettingsCard>
        <SettingsRow
          label={<label htmlFor={nameId}>{t('settings.appearance.appName')}</label>}
          description={<span id={nameDescId}>{t('settings.appearance.appNameDesc')}</span>}
        >
          <div className="flex items-center gap-2">
            <Input
              id={nameId}
              aria-describedby={nameDescId}
              value={draftName}
              maxLength={40}
              spellCheck={false}
              autoComplete="off"
              className="w-48"
              onChange={(event) => setDraftName(event.target.value)}
              onBlur={() => saveName(draftName)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') saveName(draftName)
                if (event.key === 'Escape') setDraftName(state.appName)
              }}
            />
            {renamed && (
              <Button variant="ghost" size="sm" onClick={() => saveName(state.builtName)}>
                {t('settings.appearance.appNameReset')}
              </Button>
            )}
          </div>
        </SettingsRow>

        <div className="flex flex-col gap-3 px-4 py-3">
          <span id={iconLabelId} className="text-sm font-medium text-foreground">
            {t('settings.appearance.appIcon')}
          </span>
          <div
            role="radiogroup"
            aria-labelledby={iconLabelId}
            onKeyDown={onIconKeyDown}
            className="flex flex-wrap gap-2.5"
          >
            {state.icons.map((icon) => {
              const selected = icon.id === state.appIcon
              return (
                <button
                  key={icon.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  // Roving focus: only the selected tile is in the tab order.
                  tabIndex={selected ? 0 : -1}
                  data-icon-id={icon.id}
                  onClick={() => pickIcon(icon.id)}
                  className={cn(
                    'relative flex w-[84px] flex-col items-center gap-1.5 rounded-lg p-2',
                    'transition-colors duration-micro ease-out-subtle hover:bg-fill-hover hover:duration-instant',
                    selected ? 'inset-ring-2 inset-ring-accent-solid' : 'inset-ring inset-ring-border',
                  )}
                >
                  <img src={icon.previewUrl} alt="" width={56} height={56} className="size-14" draggable={false} />
                  <span className="text-label-sm text-foreground">{t(ICON_LABEL_KEYS[icon.id])}</span>
                  {selected && (
                    <span
                      aria-hidden
                      className="absolute right-1 top-1 grid size-4 place-items-center rounded-full bg-accent-solid text-on-accent"
                    >
                      <Check className="size-3" />
                    </span>
                  )}
                </button>
              )
            })}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Button variant="secondary" size="sm" onClick={chooseImage}>
              {t('settings.appearance.appIconChoose')}
            </Button>
            <span className="text-label-sm text-secondary">
              {t('settings.appearance.appIconChooseDesc', { size: CUSTOM_ICON_MIN_SIZE })}
            </span>
          </div>
          {iconError && <p role="alert" className="text-label-sm text-destructive">{iconError}</p>}
        </div>

        {(stateKey || state.bundleState === 'failed') && (
          <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-label-sm text-secondary">
            <span className="min-w-0 flex-1">
              {state.bundleState === 'failed'
                ? t('settings.appearance.appIdentityFailed', { error: state.bundleError ?? '' })
                : t(stateKey!)}
            </span>
            {state.bundleState === 'relaunch' && (
              <Button variant="primary" size="sm" onClick={() => { void window.electronAPI.relaunchApp() }}>
                {t('settings.appearance.appIdentityRelaunchButton')}
              </Button>
            )}
          </div>
        )}
      </SettingsCard>
    </SettingsSection>
  )
}
