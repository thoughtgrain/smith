/**
 * FitnessSettingsPage: Settings › Fitness.
 *
 * A Mac can't read Apple Health, so an iPhone Shortcut saves one JSON file per day to iCloud
 * Drive › Smith › Health and Home reads that folder (fitness/types.ts). This page shows the folder
 * and what's been found there, lets another folder be picked, and walks through making the Shortcut.
 */

import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { FitnessData } from '@smith/shared/fitness/types'
import { HeaderMenu } from '@/components/ui/HeaderMenu'
import { Button } from '@/components/ui/button'
import { routes } from '@/lib/navigate'
import type { DetailsPageMeta } from '@/lib/navigation-registry'
import { SettingsCard, SettingsPage, SettingsRow, SettingsSection } from '@/components/settings'

export const meta: DetailsPageMeta = {
  navigator: 'settings',
  slug: 'fitness',
}

const STEPS = ['new', 'samples', 'more', 'sleep', 'dictionary', 'save', 'automation'] as const

const EXAMPLE = `{
  "date": "2026-12-14",
  "steps": 8412,
  "exerciseMinutes": 46,
  "activeEnergy": 520,
  "sleepHours": 7.2,
  "restingHeartRate": 58,
  "weight": 72.4,
  "weightUnit": "kg"
}`

export default function FitnessSettingsPage() {
  const { t, i18n } = useTranslation()
  const [data, setData] = useState<FitnessData | null>(null)

  useEffect(() => {
    let live = true
    window.electronAPI.getFitness().then(d => { if (live) setData(d) }).catch(err => console.error('[Fitness settings] load failed:', err))
    return () => { live = false }
  }, [])

  const setFolder = useCallback(async (folder: string | null) => {
    try {
      setData(await window.electronAPI.setFitnessFolder(folder))
    } catch (error) {
      toast.error(t('settings.fitness.saveFailed'), { description: error instanceof Error ? error.message : undefined })
    }
  }, [t])

  const choose = useCallback(async () => {
    const path = await window.electronAPI.openFolderDialog()
    if (path) await setFolder(path)
  }, [setFolder])

  const last = data?.days[data.days.length - 1]
  const status = !data ? '…'
    : data.problem ? t(`settings.fitness.problem.${data.problem}`)
    : t('settings.fitness.found', {
      count: data.days.length,
      date: last ? new Intl.DateTimeFormat(i18n.resolvedLanguage, { month: 'long', day: 'numeric' }).format(new Date(`${last.date}T12:00:00`)) : '',
    })

  return (
    <SettingsPage
      title={t('settings.fitness.title')}
      description={t('settings.fitness.description')}
      actions={<HeaderMenu route={routes.view.settings('fitness')} />}
    >
      <SettingsSection title={t('settings.fitness.folder')} description={t('settings.fitness.folderDesc')}>
        <SettingsCard>
          <SettingsRow
            label={status}
            description={<span className="break-all font-mono text-[12px]">{data?.folder ?? '…'}</span>}
            action={
              <div className="flex shrink-0 gap-1.5">
                <Button variant="ghost" size="sm" onClick={() => void setFolder(null)}>{t('settings.fitness.useDefault')}</Button>
                <Button variant="secondary" size="sm" onClick={() => void choose()}>{t('settings.fitness.chooseFolder')}</Button>
              </div>
            }
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t('settings.fitness.shortcut')} description={t('settings.fitness.shortcutDesc')}>
        <SettingsCard>
          <div className="flex flex-col gap-3 px-4 py-4">
            <ol className="flex list-decimal flex-col gap-2 pl-5 text-copy text-foreground marker:text-secondary">
              {STEPS.map(step => <li key={step}>{t(`settings.fitness.step.${step}`)}</li>)}
            </ol>
            <p className="text-label text-secondary">{t('settings.fitness.example')}</p>
            <pre className="overflow-x-auto rounded-md bg-foreground/[0.04] p-3 font-mono text-[12px] text-foreground">{EXAMPLE}</pre>
            <p className="text-label text-secondary">{t('settings.fitness.workoutsNote')}</p>
          </div>
        </SettingsCard>
      </SettingsSection>
    </SettingsPage>
  )
}
