/**
 * Quick Ask (spike) — the on/off switch and the macOS permissions it needs, in App settings.
 *
 * The setting is per device (preferences.json over direct IPC, like the default zoom), so it only
 * appears in the desktop app on macOS. (The Quick Ask window itself is English only for the spike.)
 */

import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Kbd, KbdGroup } from '@/components/ui/kbd'
import { getFileManagerName, isMac, isWebUI } from '@/lib/platform'
import { SettingsCard, SettingsRow, SettingsSection, SettingsSegmentedControl, SettingsToggle } from '@/components/settings'
import type { QuickAskDoubleTap, QuickAskFollowStrategy, QuickAskOpenWith, QuickAskPermissionKind, QuickAskStatus } from '../../../shared/quick-ask'

/** How often the section re-reads the status while Quick Ask waits on Accessibility. */
const WAITING_REFRESH_MS = 2000

function PermissionState({ ok, label }: { ok: boolean; label: string }) {
  return <span className={ok ? 'text-label-sm text-success' : 'text-label-sm text-secondary'}>{label}</span>
}

export function QuickAskSettingsSection() {
  const { t } = useTranslation()
  const quickAsk = window.electronAPI.quickAsk
  const [status, setStatus] = useState<QuickAskStatus | null>(null)

  const refresh = useCallback(async () => {
    if (!quickAsk) return
    try {
      setStatus(await quickAsk.getStatus())
    } catch (error) {
      console.error('[quickAsk] status failed', error)
    }
  }, [quickAsk])

  // Permissions are granted in System Settings: re-read when the user comes back
  useEffect(() => {
    void refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refresh])

  // Also while waiting on Accessibility: a grant made with this page still open, and the double-tap
  // starting a few seconds later, show without leaving the window first
  const waiting = !!status?.running && (!status.accessibility || status.doubleTapProblem === 'accessibility')
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => void refresh(), WAITING_REFRESH_MS)
    return () => clearInterval(timer)
  }, [waiting, refresh])

  const setEnabled = useCallback(async (enabled: boolean) => {
    if (!quickAsk) return
    setStatus(current => current && { ...current, enabled })
    const next = await quickAsk.setEnabled(enabled)
    setStatus(next)
    // macOS's own prompt, which also adds Smith to the Accessibility list with its switch
    if (enabled && next.running && !next.accessibility) await quickAsk.requestAccessibility()
  }, [quickAsk])

  const setFollow = useCallback(async (follow: QuickAskFollowStrategy) => {
    if (!quickAsk) return
    setStatus(current => current && { ...current, follow })
    await quickAsk.setFollow(follow)
    await refresh()
  }, [quickAsk, refresh])

  const setDoubleTap = useCallback(async (doubleTap: QuickAskDoubleTap) => {
    if (!quickAsk) return
    setStatus(current => current && { ...current, doubleTap })
    setStatus(await quickAsk.setDoubleTap(doubleTap))
  }, [quickAsk])

  const setOpenWith = useCallback(async (openWith: QuickAskOpenWith) => {
    if (!quickAsk) return
    setStatus(current => current && { ...current, openWith })
    setStatus(await quickAsk.setOpenWith(openWith))
  }, [quickAsk])

  const openSettings = useCallback(async (kind: QuickAskPermissionKind) => {
    if (!quickAsk) return
    // The first request adds Smith to the Accessibility list, so there's a switch to turn on
    if (kind === 'accessibility') await quickAsk.requestAccessibility()
    await quickAsk.openPermissionSettings(kind)
  }, [quickAsk])

  if (!quickAsk || !isMac || isWebUI || !status) return null

  const blocked = !status.supported || !!status.unavailableReason
  const followOptions: { value: QuickAskFollowStrategy; label: string }[] = [
    { value: 'off', label: t('settings.app.quickAsk.followOff') },
    { value: 'poll', label: t('settings.app.quickAsk.followPoll') },
    { value: 'mousemove', label: t('settings.app.quickAsk.followMouse') },
  ]
  const doubleTapOptions: { value: QuickAskDoubleTap; label: string }[] = [
    { value: 'command', label: t('settings.app.quickAsk.leftKey', { key: '⌘' }) },
    { value: 'option', label: t('settings.app.quickAsk.leftKey', { key: '⌥' }) },
    { value: 'control', label: t('settings.app.quickAsk.leftKey', { key: '⌃' }) },
    { value: 'off', label: t('settings.app.quickAsk.doubleTapOff') },
  ]
  const openWithOptions: { value: QuickAskOpenWith; label: string }[] = [
    { value: 'pie', label: t('settings.app.quickAsk.opensPie') },
    { value: 'panel', label: t('settings.app.quickAsk.opensPanel') },
  ]
  // Only once it's on: the tap waits for Accessibility (or, just allowed, for its helper to restart),
  // or the addon is missing from this build
  const doubleTapNote = status.doubleTap === 'off' ? undefined
    : status.doubleTapProblem === 'accessibility'
      ? t(status.accessibility ? 'settings.app.quickAsk.doubleTapStarting' : 'settings.app.quickAsk.doubleTapNeedsAccessibility')
      : status.doubleTapProblem === 'unavailable' ? t('settings.app.quickAsk.doubleTapUnavailable')
        : undefined
  const screenStatus: Record<string, string> = {
    granted: t('settings.app.quickAsk.allowed'),
    denied: t('settings.app.quickAsk.notAllowed'),
    restricted: t('settings.app.quickAsk.restricted'),
    'not-determined': t('settings.app.quickAsk.notDetermined'),
  }
  const openSystemSettings = t('settings.app.quickAsk.openSystemSettings')
  // A switch left on for a build signed by someone else stays on in System Settings but doesn't
  // apply, and apps can't see that (it's in the TCC database). Dev builds use the terminal's switch.
  const accessibilityDescription = status.accessibility || !status.packaged
    ? t('settings.app.quickAsk.accessibilityDescription')
    : `${t('settings.app.quickAsk.accessibilityDescription')} ${t('settings.app.quickAsk.accessibilityStaleSwitch', { button: openSystemSettings })}`

  return (
    <SettingsSection title={t('settings.app.quickAsk.title')} description={t('settings.app.quickAsk.description')}>
      <SettingsCard>
        <SettingsToggle
          label="Quick Ask"
          description={status.unavailableReason ?? t('settings.app.quickAsk.toggleDescription')}
          checked={status.enabled && !blocked}
          disabled={blocked}
          onCheckedChange={(enabled) => void setEnabled(enabled)}
        />
        {status.enabled && !blocked && (
          <>
            <SettingsRow
              label={t('settings.app.quickAsk.shortcut')}
              description={status.shortcutRegistered ? undefined : t('settings.app.quickAsk.shortcutTaken')}
              inCard
            >
              <KbdGroup>
                <Kbd>⌃</Kbd>
                <Kbd>⌥</Kbd>
                <Kbd>Space</Kbd>
              </KbdGroup>
            </SettingsRow>
            <SettingsRow
              label={t('settings.app.quickAsk.doubleTap')}
              description={doubleTapNote ?? t('settings.app.quickAsk.doubleTapDescription')}
              inCard
            >
              <SettingsSegmentedControl
                value={status.doubleTap}
                onValueChange={(value) => void setDoubleTap(value)}
                options={doubleTapOptions}
                aria-label={t('settings.app.quickAsk.doubleTap')}
              />
            </SettingsRow>
            <SettingsRow label={t('settings.app.quickAsk.opens')} description={t('settings.app.quickAsk.opensDescription')} inCard>
              <SettingsSegmentedControl
                value={status.openWith}
                onValueChange={(value) => void setOpenWith(value)}
                options={openWithOptions}
                aria-label={t('settings.app.quickAsk.opens')}
              />
            </SettingsRow>
            {!status.packaged && (
              <SettingsRow
                label={t('settings.app.quickAsk.devBuild')}
                description={t('settings.app.quickAsk.devBuildDescription')}
                inCard
              />
            )}
            <SettingsRow
              label={t('settings.app.quickAsk.accessibility')}
              description={accessibilityDescription}
              action={!status.accessibility && (
                <Button variant="secondary" size="sm" onClick={() => void openSettings('accessibility')}>{openSystemSettings}</Button>
              )}
              inCard
            >
              <PermissionState ok={status.accessibility} label={status.accessibility ? screenStatus.granted : screenStatus.denied} />
            </SettingsRow>
            <SettingsRow
              label={t('settings.app.quickAsk.screenRecording')}
              description={t('settings.app.quickAsk.screenRecordingDescription')}
              action={status.screenRecording !== 'granted' && (
                <Button variant="secondary" size="sm" onClick={() => void openSettings('screen')}>{openSystemSettings}</Button>
              )}
              inCard
            >
              <PermissionState ok={status.screenRecording === 'granted'} label={screenStatus[status.screenRecording] ?? status.screenRecording} />
            </SettingsRow>
            <SettingsRow
              label={t('settings.app.quickAsk.browsers')}
              description={t('settings.app.quickAsk.browsersDescription')}
              action={<Button variant="ghost" size="sm" onClick={() => void openSettings('automation')}>{openSystemSettings}</Button>}
              inCard
            />
            <SettingsRow
              label={t('settings.app.quickAsk.followPointerExperiment')}
              description={t('settings.app.quickAsk.followDescription')}
              inCard
            >
              <SettingsSegmentedControl
                value={status.follow}
                onValueChange={(follow) => void setFollow(follow)}
                options={followOptions}
                aria-label={t('settings.app.quickAsk.followPointer')}
              />
            </SettingsRow>
            {status.metricsPath && (
              <SettingsRow label={t('settings.app.quickAsk.measurements')} description={status.metricsPath} inCard
                action={(
                  <Button variant="ghost" size="sm" onClick={() => void window.electronAPI.showInFolder(status.metricsPath!)}>
                    {t('sessionMenu.showInFileManager', { fileManager: getFileManagerName() })}
                  </Button>
                )}
              />
            )}
          </>
        )}
      </SettingsCard>
    </SettingsSection>
  )
}
