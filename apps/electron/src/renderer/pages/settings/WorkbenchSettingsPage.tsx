/**
 * WorkbenchSettingsPage: Workbench's two models (docs/workbench/plan.md → Models).
 *
 * - **Edit model:** writes an inspector change the canvas can't place itself, when a layer's
 *   classes are built in code. One short answer per edit, so a small, fast model fits.
 * - **Agent model:** runs what I ask in the ask bar, as a chat in the project's folder.
 *
 * Only local (localhost) connections are offered, the same rule as Settings → Writing: the
 * project's code never leaves this Mac. Automatic uses the first local one. With none, the page
 * says so and links to Settings → AI.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { LlmConnection } from '@craft-agent/shared/config'
import type { WorkbenchModelRole, WorkbenchModels } from '@craft-agent/shared/config/smith-workbench'
import { HeaderMenu } from '@/components/ui/HeaderMenu'
import { Button } from '@/components/ui/button'
import { routes } from '@/lib/navigate'
import { useNavigation } from '@/contexts/NavigationContext'
import type { DetailsPageMeta } from '@/lib/navigation-registry'
import { SettingsPage, SettingsSection, SettingsCard, SettingsRow, SettingsMenuSelectRow } from '@/components/settings'

export const meta: DetailsPageMeta = {
  navigator: 'settings',
  slug: 'workbench',
}

const AUTOMATIC = '__automatic__'

/** Loopback only, the same test the server applies (llm-connections.ts isLocalConnection) */
function isLocal(connection: Pick<LlmConnection, 'baseUrl'>): boolean {
  if (!connection.baseUrl?.trim()) return false
  try {
    const host = new URL(connection.baseUrl.trim()).hostname.replace(/^\[|\]$/g, '')
    return host === 'localhost' || host === '127.0.0.1' || host === '::1'
  } catch {
    return false
  }
}

const EMPTY: WorkbenchModels = { edit: { picked: null, effective: null }, agent: { picked: null, effective: null } }

export default function WorkbenchSettingsPage() {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const [connections, setConnections] = useState<LlmConnection[]>([])
  const [models, setModels] = useState<WorkbenchModels>(EMPTY)

  useEffect(() => {
    let live = true
    void Promise.all([window.electronAPI.listLlmConnections(), window.electronAPI.getWorkbenchModels()])
      .then(([all, current]) => {
        if (!live) return
        setConnections(all)
        setModels(current)
      })
      .catch(error => console.error('[Workbench settings] load failed:', error))
    return () => { live = false }
  }, [])

  const local = useMemo(() => connections.filter(isLocal), [connections])

  const pick = useCallback(async (role: WorkbenchModelRole, value: string) => {
    try {
      setModels(await window.electronAPI.setWorkbenchModel(role, value === AUTOMATIC ? null : value))
    } catch (error) {
      toast.error(t('settings.workbench.modelFailed'), { description: error instanceof Error ? error.message : undefined })
    }
  }, [t])

  const modelLine = (c: LlmConnection) => [c.defaultModel, c.baseUrl].filter(Boolean).join(' · ')

  const row = (role: WorkbenchModelRole) => {
    const choice = models[role]
    const effective = local.find(c => c.slug === choice.effective)
    return (
      <SettingsMenuSelectRow
        label={t(`settings.workbench.${role}Model`)}
        description={[t(`settings.workbench.${role}ModelDesc`), effective ? t('settings.workbench.using', { name: effective.name }) : null].filter(Boolean).join(' ')}
        value={choice.picked && local.some(c => c.slug === choice.picked) ? choice.picked : AUTOMATIC}
        onValueChange={value => void pick(role, value)}
        menuWidth={320}
        options={[
          { value: AUTOMATIC, label: t('settings.workbench.automatic'), description: t('settings.workbench.automaticDesc') },
          ...local.map(c => ({ value: c.slug, label: c.name, description: modelLine(c) })),
        ]}
      />
    )
  }

  return (
    <SettingsPage
      title={t('settings.workbench.title')}
      description={t('settings.workbench.description')}
      actions={<HeaderMenu route={routes.view.settings('workbench')} />}
    >
      <SettingsSection title={t('settings.workbench.models')} description={t('settings.workbench.modelsDesc')}>
        <SettingsCard>
          {local.length === 0 ? (
            <SettingsRow
              label={t('settings.workbench.noLocalModel')}
              description={t('settings.workbench.noLocalModelDesc')}
              action={<Button variant="secondary" size="sm" onClick={() => navigate(routes.view.settings('ai'))}>{t('settings.workbench.addLocalModel')}</Button>}
            />
          ) : (
            <>
              {row('edit')}
              {row('agent')}
            </>
          )}
        </SettingsCard>
      </SettingsSection>
    </SettingsPage>
  )
}
