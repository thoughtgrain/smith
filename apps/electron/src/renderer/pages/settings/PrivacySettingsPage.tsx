/**
 * PrivacySettingsPage (Smith): Settings → Privacy.
 *
 * One switch for each thing upstream sends off this machine besides the models and sources the
 * person set up (packages/shared/src/config/smith-privacy.ts). Every switch starts off. Each row
 * says what would be sent, to whom, and when a change takes effect, so turning one on is an
 * informed choice rather than a guess.
 */

import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { SmithPrivacy, SmithPrivacyId, SmithPrivacyState } from '@craft-agent/shared/config/smith-privacy'
import { HeaderMenu } from '@/components/ui/HeaderMenu'
import { routes } from '@/lib/navigate'
import { setRendererPrivacy } from '@/lib/privacy-state'
import type { DetailsPageMeta } from '@/lib/navigation-registry'
import { SettingsPage, SettingsSection, SettingsCard, SettingsToggle } from '@/components/settings'

export const meta: DetailsPageMeta = {
  navigator: 'settings',
  slug: 'privacy',
}

/** Literal keys, so the i18n coverage check sees every one. */
const ROWS: Array<{ id: SmithPrivacyId; label: string; description: string }> = [
  { id: 'remoteIcons', label: 'settings.privacy.remoteIcons', description: 'settings.privacy.remoteIconsDesc' },
  { id: 'oauthRelay', label: 'settings.privacy.oauthRelay', description: 'settings.privacy.oauthRelayDesc' },
  { id: 'pageSharing', label: 'settings.privacy.pageSharing', description: 'settings.privacy.pageSharingDesc' },
  { id: 'piAttribution', label: 'settings.privacy.piAttribution', description: 'settings.privacy.piAttributionDesc' },
  { id: 'piModelCatalog', label: 'settings.privacy.piModelCatalog', description: 'settings.privacy.piModelCatalogDesc' },
  { id: 'crashReports', label: 'settings.privacy.crashReports', description: 'settings.privacy.crashReportsDesc' },
]

export default function PrivacySettingsPage() {
  const { t } = useTranslation()
  const [state, setState] = useState<SmithPrivacyState | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    window.electronAPI?.getSmithPrivacy?.()
      .then((next) => { if (live) setState(next) })
      .catch((err: unknown) => { if (live) setError(err instanceof Error ? err.message : String(err)) })
    return () => { live = false }
  }, [])

  const toggle = useCallback((id: SmithPrivacyId, value: boolean) => {
    setError(null)
    // Show the change at once; put it back if the server refuses it
    setState((s) => (s ? { ...s, privacy: { ...s.privacy, [id]: value } } : s))
    const patch: SmithPrivacy = { [id]: value }
    window.electronAPI.setSmithPrivacy(patch)
      .then((next) => {
        setState(next)
        setRendererPrivacy(next.privacy)
      })
      .catch((err: unknown) => {
        setState((s) => (s ? { ...s, privacy: { ...s.privacy, [id]: !value } } : s))
        setError(err instanceof Error ? err.message : String(err))
      })
  }, [])

  return (
    <SettingsPage
      title={t('settings.privacy.title')}
      description={t('settings.privacy.pageDescription')}
      actions={<HeaderMenu route={routes.view.settings('privacy')} />}
    >
      <SettingsSection title={t('settings.privacy.sending')} description={t('settings.privacy.sendingDesc')}>
        {state && (
          <SettingsCard>
            {ROWS.map((row) => (
              <SettingsToggle
                key={row.id}
                label={t(row.label)}
                description={
                  row.id === 'crashReports' && state.crashReportsAvailable === false
                    ? `${t(row.description)} ${t('settings.privacy.crashReportsUnavailable')}`
                    : t(row.description)
                }
                checked={state.privacy[row.id]}
                onCheckedChange={(value) => toggle(row.id, value)}
              />
            ))}
          </SettingsCard>
        )}
        {error && <p role="alert" className="text-label-sm text-destructive">{error}</p>}
      </SettingsSection>

      <SettingsSection title={t('settings.privacy.elsewhere')}>
        <p className="text-label-sm text-secondary">{t('settings.privacy.elsewhereDesc')}</p>
      </SettingsSection>
    </SettingsPage>
  )
}
