/**
 * HomeSettingsPage: Settings › Home.
 *
 * - **Opening Smith:** Home when Smith starts, or the last chat as before.
 * - **Background:** a folder of pictures on this Mac (they never leave it), Unsplash (a request to
 *   images.unsplash.com each time a picture loads), or none. For a folder: choose it, see how many
 *   pictures it has and a few previews, and pick when the picture changes. The dim slider darkens
 *   the picture behind the content.
 */

import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { HomeBackgroundChange, HomeBackgroundSettings, HomeFolderSummary, HomeSettings } from '@smith/shared/home/types'
import { HOME_DIM_MAX, HOME_DIM_MIN } from '@smith/shared/home/types'
import { HeaderMenu } from '@/components/ui/HeaderMenu'
import { Button } from '@/components/ui/button'
import { routes } from '@/lib/navigate'
import { cn } from '@/lib/utils'
import type { DetailsPageMeta } from '@/lib/navigation-registry'
import {
  SettingsCard,
  SettingsMenuSelectRow,
  SettingsPage,
  SettingsRadioCard,
  SettingsRadioGroup,
  SettingsRow,
  SettingsSection,
  SettingsToggle,
} from '@/components/settings'
import { HOME_SETTINGS_CHANGED_EVENT } from '@/components/home/HomeBackground'
import { rememberHomeOnLaunch } from '@/lib/home-launch'

export const meta: DetailsPageMeta = {
  navigator: 'settings',
  slug: 'home',
}

export default function HomeSettingsPage() {
  const { t } = useTranslation()
  const [settings, setSettings] = useState<HomeSettings | null>(null)
  const [folder, setFolder] = useState<HomeFolderSummary | null>(null)
  const [dim, setDim] = useState<number | null>(null)

  const loadFolder = useCallback(async () => {
    try {
      setFolder(await window.electronAPI.getHomeFolderSummary())
    } catch {
      setFolder(null)
    }
  }, [])

  useEffect(() => {
    let live = true
    window.electronAPI.getHomeSettings()
      .then(s => { if (live) { setSettings(s); setDim(s.background.dim); rememberHomeOnLaunch(s.openOnLaunch) } })
      .catch(err => console.error('[Home settings] load failed:', err))
    void loadFolder()
    return () => { live = false }
  }, [loadFolder])

  const save = useCallback(async (patch: { openOnLaunch?: boolean; dailyQuestion?: boolean; accentFromPicture?: boolean; background?: Partial<HomeBackgroundSettings> }) => {
    try {
      const next = await window.electronAPI.setHomeSettings(patch)
      setSettings(next)
      rememberHomeOnLaunch(next.openOnLaunch)
      window.dispatchEvent(new Event(HOME_SETTINGS_CHANGED_EVENT))
      return next
    } catch (error) {
      toast.error(t('settings.home.saveFailed'), { description: error instanceof Error ? error.message : undefined })
      return null
    }
  }, [t])

  const chooseFolder = useCallback(async () => {
    const path = await window.electronAPI.openFolderDialog()
    if (!path) return
    if (await save({ background: { folder: path, source: 'folder' } })) await loadFolder()
  }, [save, loadFolder])

  // The slider saves when it's let go (or on each key press), not on every step of a drag
  const commitDim = useCallback(() => {
    if (dim != null && settings && dim !== settings.background.dim) void save({ background: { dim } })
  }, [dim, settings, save])

  if (!settings) {
    return <SettingsPage title={t('settings.home.title')} description={t('settings.home.description')}>{null}</SettingsPage>
  }

  const bg = settings.background
  const folderLine = !bg.folder
    ? t('settings.home.noFolder')
    : folder?.problem
      ? t(`home.background.problem.${folder.problem}`)
      : folder
        ? t('settings.home.pictureCount', { count: folder.count })
        : '…'

  const folderDetails = (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 break-all rounded-md bg-foreground/[0.04] px-2.5 py-1.5 font-mono text-[12px] text-foreground">
          {bg.folder ?? t('settings.home.noFolder')}
        </span>
        <Button variant="secondary" size="sm" onClick={() => void chooseFolder()}>{t('settings.home.chooseFolder')}</Button>
      </div>
      <p className="text-label text-secondary">{folderLine}</p>
      {folder && folder.previews.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6" aria-label={t('settings.home.previews')}>
          {folder.previews.map(p => (
            <li key={p.name}>
              <img src={p.dataUrl} alt={p.name} className="aspect-[4/3] w-full rounded-md object-cover shadow-elev-1" />
            </li>
          ))}
        </ul>
      )}
    </div>
  )

  return (
    <SettingsPage
      title={t('settings.home.title')}
      description={t('settings.home.description')}
      actions={<HeaderMenu route={routes.view.settings('home')} />}
    >
      <SettingsSection title={t('settings.home.opening')}>
        <SettingsCard>
          <SettingsToggle
            inCard
            label={t('settings.home.openOnLaunch')}
            description={t('settings.home.openOnLaunchDesc')}
            checked={settings.openOnLaunch}
            onCheckedChange={checked => void save({ openOnLaunch: checked })}
          />
          <SettingsToggle
            inCard
            label={t('settings.home.dailyQuestion')}
            description={t('settings.home.dailyQuestionDesc')}
            checked={settings.dailyQuestion}
            onCheckedChange={checked => void save({ dailyQuestion: checked })}
          />
          <SettingsToggle
            inCard
            label={t('settings.home.accentFromPicture')}
            description={t('settings.home.accentFromPictureDesc')}
            checked={settings.accentFromPicture}
            onCheckedChange={checked => void save({ accentFromPicture: checked })}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t('settings.home.background')} description={t('settings.home.backgroundDesc')}>
        <SettingsRadioGroup
          aria-label={t('settings.home.background')}
          value={bg.source}
          onValueChange={source => void save({ background: { source } }).then(() => loadFolder())}
        >
          <SettingsRadioCard
            value="folder"
            label={t('settings.home.source.folder')}
            description={t('settings.home.source.folderDesc')}
            expandedContent={folderDetails}
          />
          <SettingsRadioCard value="unsplash" label={t('settings.home.source.unsplash')} description={t('settings.home.source.unsplashDesc')} />
          <SettingsRadioCard value="none" label={t('settings.home.source.none')} description={t('settings.home.source.noneDesc')} />
        </SettingsRadioGroup>
      </SettingsSection>

      {bg.source !== 'none' && (
        <SettingsSection title={t('settings.home.picture')}>
          <SettingsCard>
            <SettingsMenuSelectRow
              inCard
              label={t('settings.home.change')}
              value={bg.change}
              onValueChange={value => void save({ background: { change: value as HomeBackgroundChange } })}
              options={[
                { value: 'open', label: t('settings.home.change.open') },
                { value: 'daily', label: t('settings.home.change.daily') },
                { value: 'manual', label: t('settings.home.change.manual') },
              ]}
            />
            <SettingsRow
              inCard
              label={t('settings.home.dim')}
              description={t('settings.home.dimDesc')}
              action={
                <div className="flex w-56 shrink-0 items-center gap-3">
                  <input
                    type="range"
                    min={HOME_DIM_MIN}
                    max={HOME_DIM_MAX}
                    step={5}
                    value={dim ?? bg.dim}
                    aria-label={t('settings.home.dim')}
                    aria-valuetext={t('settings.home.dimValue', { percent: dim ?? bg.dim })}
                    onChange={e => setDim(Number(e.target.value))}
                    onPointerUp={commitDim}
                    onKeyUp={commitDim}
                    onBlur={commitDim}
                    className={cn(
                      // Drawn by hand: the browser's own track is a pale grey that falls to about 1.1:1 on a light card.
                      // The track takes the control edge colour (3:1 or better) and the thumb the accent (6:1 or better).
                      'h-6 flex-1 cursor-pointer appearance-none bg-transparent outline-none',
                      '[&::-webkit-slider-runnable-track]:h-1.5 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-[var(--border-control)]',
                      '[&::-webkit-slider-thumb]:-mt-[5px] [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-background [&::-webkit-slider-thumb]:bg-accent-solid',
                      '[&::-moz-range-track]:h-1.5 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-[var(--border-control)]',
                      '[&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-background [&::-moz-range-thumb]:bg-accent-solid',
                      'focus-visible:[&::-webkit-slider-thumb]:ring-2 focus-visible:[&::-webkit-slider-thumb]:ring-focus focus-visible:[&::-webkit-slider-thumb]:ring-offset-1',
                    )}
                  />
                  <span className="w-10 text-right text-label tabular-nums text-secondary">{dim ?? bg.dim}%</span>
                </div>
              }
            />
          </SettingsCard>
        </SettingsSection>
      )}
    </SettingsPage>
  )
}
