/**
 * FeaturesSettingsPage: Smith's feature modules (config/smith-modules.ts).
 *
 * Writing, Workbench and Feed, each on by default. Turning one off removes it from the sidebar,
 * its view and its settings page, and the server refuses its channels, so nothing of it runs or
 * fetches. Its files stay where they are and come back when it's turned on again.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import type { FeatureModuleId, SmithModulesState } from '@craft-agent/shared/config/smith-modules'
import { HeaderMenu } from '@/components/ui/HeaderMenu'
import { notifySmithModulesChanged } from '@/hooks/useSmithModules'
import { routes } from '@/lib/navigate'
import type { DetailsPageMeta } from '@/lib/navigation-registry'
import { SettingsPage, SettingsSection, SettingsCard, SettingsToggle } from '@/components/settings'

export const meta: DetailsPageMeta = {
  navigator: 'settings',
  slug: 'features',
}

/** Same order as FEATURE_MODULES (smith-modules.ts is Node-only, so the list is repeated here) */
const FEATURES: readonly FeatureModuleId[] = ['writing', 'workbench', 'draw', 'shopping', 'feed']

export default function FeaturesSettingsPage() {
  const { t } = useTranslation()
  const [state, setState] = React.useState<SmithModulesState | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    let live = true
    window.electronAPI.getSmithModules()
      .then(next => { if (live) setState(next) })
      .catch(err => { if (live) setError(err instanceof Error ? err.message : String(err)) })
    return () => { live = false }
  }, [])

  const toggle = React.useCallback((id: FeatureModuleId, on: boolean) => {
    setError(null)
    setState(s => (s ? { ...s, modules: { ...s.modules, [id]: on } } : s))
    window.electronAPI.setSmithModules({ [id]: on })
      .then(next => {
        setState(next)
        notifySmithModulesChanged(next.modules)
      })
      .catch((err: unknown) => {
        setState(s => (s ? { ...s, modules: { ...s.modules, [id]: !on } } : s))
        setError(err instanceof Error ? err.message : String(err))
      })
  }, [])

  return (
    <SettingsPage
      title={t('settings.features.title')}
      description={t('settings.features.description')}
      actions={<HeaderMenu route={routes.view.settings('features')} />}
    >
      <SettingsSection title={t('settings.features.section')} description={t('settings.features.sectionDesc')}>
        <SettingsCard>
          {state && FEATURES.map(id => (
            <SettingsToggle
              key={id}
              label={t(`settings.features.${id}`)}
              description={t(`settings.features.${id}Desc`)}
              checked={state.modules[id]}
              onCheckedChange={on => toggle(id, on)}
            />
          ))}
        </SettingsCard>
        {error && <p role="alert" className="text-label-sm text-destructive">{error}</p>}
      </SettingsSection>
    </SettingsPage>
  )
}
