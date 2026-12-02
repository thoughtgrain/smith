/**
 * ClaudeModuleSection: Settings → AI → Claude sign-in (Smith).
 *
 * Switches the Claude sign-in module (config/smith-modules.ts): upstream's Claude backend on
 * Anthropic's Claude Agent SDK, which runs Anthropic's `claude` program. Off by default. When
 * this build doesn't carry the program, the section says so beside the switch rather than
 * letting a chat fail later.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import type { SmithModulesState } from '@craft-agent/shared/config/smith-modules'
import { notifySmithModulesChanged } from '@/hooks/useSmithModules'
import { SettingsCard } from './SettingsCard'
import { SettingsSection } from './SettingsSection'
import { SettingsToggle } from './SettingsToggle'

export function ClaudeModuleSection() {
  const { t } = useTranslation()
  const [state, setState] = React.useState<SmithModulesState | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    let live = true
    window.electronAPI?.getSmithModules?.()
      .then((next) => { if (live) setState(next) })
      .catch(() => {})
    return () => { live = false }
  }, [])

  const setClaude = React.useCallback((claude: boolean) => {
    setError(null)
    setState((s) => (s ? { ...s, modules: { ...s.modules, claude } } : s))
    window.electronAPI.setSmithModules({ claude })
      .then((next) => {
        setState(next)
        notifySmithModulesChanged(next.modules)
      })
      .catch((err: unknown) => {
        setState((s) => (s ? { ...s, modules: { ...s.modules, claude: !claude } } : s))
        setError(err instanceof Error ? err.message : String(err))
      })
  }, [])

  if (!state) return null
  const missingBinary = state.modules.claude && state.claudeBinary === false

  return (
    <SettingsSection title={t('settings.ai.claudeModule')} description={t('settings.ai.claudeModuleDesc')}>
      <SettingsCard>
        <SettingsToggle
          label={t('settings.ai.claudeModuleToggle')}
          description={t('settings.ai.claudeModuleToggleDesc')}
          checked={state.modules.claude}
          onCheckedChange={setClaude}
        />
      </SettingsCard>
      {missingBinary && (
        <p role="status" className="text-label-sm text-secondary">{t('settings.ai.claudeModuleNoBinary')}</p>
      )}
      {error && <p role="alert" className="text-label-sm text-destructive">{error}</p>}
    </SettingsSection>
  )
}
