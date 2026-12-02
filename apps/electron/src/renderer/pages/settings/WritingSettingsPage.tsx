/**
 * WritingSettingsPage: The Writing settings.
 *
 * - **Library:** the folder the Writing view's drafts and daily notes live in (default ~/knowledge/writing,
 *   where Lookout's `kb` already finds them). Choose another or go back to the default.
 * - **Writing model:** which model writes the daily prompt now, and the Margin and quick
 *   actions later. Only local (localhost) connections are offered: the notes and drafts the Writing view
 *   sends never leave this machine. Automatic uses the first local one. With none, the row
 *   says so and links to Settings → AI to add one.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { LlmConnection } from '@craft-agent/shared/config'
import { ON_DEVICE_WRITING_MODEL, type WritingConnectionSetting } from '@craft-agent/shared/writing/types'
import { HeaderMenu } from '@/components/ui/HeaderMenu'
import { Button } from '@/components/ui/button'
import { routes } from '@/lib/navigate'
import { useNavigation } from '@/contexts/NavigationContext'
import type { DetailsPageMeta } from '@/lib/navigation-registry'
import { SettingsPage, SettingsSection, SettingsCard, SettingsRow, SettingsMenuSelectRow } from '@/components/settings'

export const meta: DetailsPageMeta = {
  navigator: 'settings',
  slug: 'writing',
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

export default function WritingSettingsPage() {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const [root, setRoot] = useState<string | null>(null)
  const [isDefaultRoot, setIsDefaultRoot] = useState(true)
  const [connections, setConnections] = useState<LlmConnection[]>([])
  const [setting, setSetting] = useState<WritingConnectionSetting>({ picked: null, effective: null })
  const [styleNote, setStyleNote] = useState('')
  const [savedStyleNote, setSavedStyleNote] = useState('')

  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const [path, all, current, style] = await Promise.all([
          window.electronAPI.getWritingRoot(),
          window.electronAPI.listLlmConnections(),
          window.electronAPI.getWritingConnection(),
          window.electronAPI.getWritingStyle(),
        ])
        if (!live) return
        setRoot(path)
        // The default is ~/knowledge/writing; a path ending there needs no "Use default"
        setIsDefaultRoot(/[/\\]knowledge[/\\]writing$/.test(path))
        setConnections(all)
        setSetting(current)
        setStyleNote(style)
        setSavedStyleNote(style)
      } catch (error) {
        console.error('[Writing settings] load failed:', error)
      }
    })()
    return () => { live = false }
  }, [])

  const local = useMemo(() => connections.filter(isLocal), [connections])
  // Apple's on-device model, where the host has one (Electron on a Mac)
  const onDevice = setting.onDevice && setting.onDevice !== 'unsupported' ? setting.onDevice : null
  const effectiveName = setting.effective === ON_DEVICE_WRITING_MODEL
    ? t('settings.writing.onDevice')
    : local.find(c => c.slug === setting.effective)?.name

  const chooseFolder = useCallback(async () => {
    const path = await window.electronAPI.openFolderDialog()
    if (!path) return
    try {
      const next = await window.electronAPI.setWritingRoot(path)
      setRoot(next)
      setIsDefaultRoot(false)
    } catch (error) {
      toast.error(t('settings.writing.folderFailed'), { description: error instanceof Error ? error.message : undefined })
    }
  }, [t])

  const resetToDefaultFolder = useCallback(async () => {
    const next = await window.electronAPI.setWritingRoot(null)
    setRoot(next)
    setIsDefaultRoot(true)
  }, [])

  const pickModel = useCallback(async (value: string) => {
    try {
      setSetting(await window.electronAPI.setWritingConnection(value === AUTOMATIC ? null : value))
    } catch (error) {
      toast.error(t('settings.writing.modelFailed'), { description: error instanceof Error ? error.message : undefined })
    }
  }, [t])

  const saveStyle = useCallback(async () => {
    try {
      const saved = await window.electronAPI.setWritingStyle(styleNote)
      setStyleNote(saved)
      setSavedStyleNote(saved)
    } catch (error) {
      toast.error(t('settings.writing.styleFailed'), { description: error instanceof Error ? error.message : undefined })
    }
  }, [styleNote, t])

  const modelLine = (c: LlmConnection) => [c.defaultModel, c.baseUrl].filter(Boolean).join(' · ')

  return (
    <SettingsPage
      title={t('settings.writing.title')}
      description={t('settings.writing.description')}
      actions={<HeaderMenu route={routes.view.settings('writing')} />}
    >
      <SettingsSection title={t('settings.writing.library')} description={t('settings.writing.libraryDesc')}>
        <SettingsCard>
          <SettingsRow
            label={t('settings.writing.folder')}
            description={<span className="break-all font-mono text-[12px]">{root ?? '…'}</span>}
            action={
              <div className="flex shrink-0 gap-1.5">
                {!isDefaultRoot && (
                  <Button variant="ghost" size="sm" onClick={() => void resetToDefaultFolder()}>{t('settings.writing.useDefault')}</Button>
                )}
                <Button variant="secondary" size="sm" onClick={() => void chooseFolder()}>{t('settings.writing.chooseFolder')}</Button>
              </div>
            }
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t('settings.writing.model')} description={t('settings.writing.modelDesc')}>
        <SettingsCard>
          {local.length === 0 && !onDevice ? (
            <SettingsRow
              label={t('settings.writing.noLocalModel')}
              description={t('settings.writing.noLocalModelDesc')}
              action={<Button variant="secondary" size="sm" onClick={() => navigate(routes.view.settings('ai'))}>{t('settings.writing.addLocalModel')}</Button>}
            />
          ) : (
            <SettingsMenuSelectRow
              label={t('settings.writing.writingModel')}
              description={effectiveName ? t('settings.writing.using', { name: effectiveName }) : undefined}
              value={setting.picked && (local.some(c => c.slug === setting.picked) || (setting.picked === ON_DEVICE_WRITING_MODEL && onDevice)) ? setting.picked : AUTOMATIC}
              onValueChange={value => void pickModel(value)}
              menuWidth={320}
              options={[
                { value: AUTOMATIC, label: t('settings.writing.automatic'), description: t(onDevice ? 'settings.writing.automaticOnDeviceDesc' : 'settings.writing.automaticDesc') },
                ...(onDevice ? [{ value: ON_DEVICE_WRITING_MODEL, label: t('settings.writing.onDevice'), description: t(`settings.writing.onDeviceStatus.${onDevice}`) }] : []),
                ...local.map(c => ({ value: c.slug, label: c.name, description: modelLine(c) })),
              ]}
            />
          )}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t('settings.writing.style')} description={t('settings.writing.styleDesc')}>
        <SettingsCard>
          <div className="flex flex-col gap-2 px-4 py-3">
            <label htmlFor="writing-style-note" className="text-label font-medium text-foreground">{t('settings.writing.styleLabel')}</label>
            <textarea
              id="writing-style-note"
              rows={4}
              maxLength={1000}
              value={styleNote}
              onChange={e => setStyleNote(e.target.value)}
              className="resize-y rounded-md bg-[var(--fill-hover)] px-2.5 py-2 text-label text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            />
            <div className="flex justify-end">
              <Button variant="secondary" size="sm" disabled={styleNote === savedStyleNote} onClick={() => void saveStyle()}>{t('settings.writing.saveStyle')}</Button>
            </div>
          </div>
        </SettingsCard>
      </SettingsSection>
    </SettingsPage>
  )
}
