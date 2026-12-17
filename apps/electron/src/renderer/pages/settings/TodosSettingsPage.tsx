/**
 * TodosSettingsPage: Settings › Tasks.
 *
 * - **Where tasks live:** Apple Reminders (the lists picked below, read and written in place) or
 *   Smith's own list.
 * - **Reminders access:** asks macOS once; if it was turned off, says where to turn it back on.
 * - **Lists:** which Reminders lists show in Smith, and which one new tasks go to.
 */

import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { TodosSettings, TodosState } from '@smith/shared/todos/types'
import { HeaderMenu } from '@/components/ui/HeaderMenu'
import { routes } from '@/lib/navigate'
import type { DetailsPageMeta } from '@/lib/navigation-registry'
import { SettingsCard, SettingsMenuSelectRow, SettingsPage, SettingsRadioCard, SettingsRadioGroup, SettingsSection, SettingsToggle } from '@/components/settings'
import { SetupNotice } from '@/components/todos/SetupNotice'
import { useTodos } from '@/components/todos/useTodos'

export const meta: DetailsPageMeta = {
  navigator: 'settings',
  slug: 'todos',
}

export default function TodosSettingsPage() {
  const { t } = useTranslation()
  const { setState: shareState } = useTodos()
  const [state, setState] = useState<TodosState | null>(null)

  useEffect(() => {
    let live = true
    window.electronAPI.getTodosState().then(s => { if (live) setState(s) }).catch(err => console.error('[Tasks settings] load failed:', err))
    return () => { live = false }
  }, [])

  const save = useCallback(async (patch: Partial<TodosSettings>) => {
    try {
      const next = await window.electronAPI.setTodosSettings(patch)
      setState(next)
      shareState(next)
    } catch (error) {
      toast.error(t('settings.todos.saveFailed'), { description: error instanceof Error ? error.message : undefined })
    }
  }, [t, shareState])

  if (!state) return <SettingsPage title={t('settings.todos.title')} description={t('settings.todos.description')}>{null}</SettingsPage>

  const { settings } = state
  const remindersLists = state.lists.filter(l => l.source === 'reminders')
  const picked = remindersLists.filter(l => settings.lists.includes(l.id))

  const toggleList = (id: string, on: boolean) => {
    const lists = on ? [...settings.lists, id] : settings.lists.filter(x => x !== id)
    const defaultList = settings.defaultList && lists.includes(settings.defaultList) ? settings.defaultList : lists[0] ?? null
    void save({ lists, defaultList })
  }

  return (
    <SettingsPage
      title={t('settings.todos.title')}
      description={t('settings.todos.description')}
      actions={<HeaderMenu route={routes.view.settings('todos')} />}
    >
      <SettingsSection title={t('settings.todos.where')}>
        <SettingsRadioGroup aria-label={t('settings.todos.where')} value={settings.source} onValueChange={source => void save({ source })}>
          <SettingsRadioCard
            value="reminders"
            label={t('settings.todos.source.reminders')}
            description={t('settings.todos.source.remindersDesc')}
            disabled={state.access === 'unsupported'}
          />
          <SettingsRadioCard value="smith" label={t('settings.todos.source.smith')} description={t('settings.todos.source.smithDesc')} />
        </SettingsRadioGroup>
      </SettingsSection>

      {state.access === 'unsupported' && <p className="text-label text-secondary">{t('todos.setup.unsupported')}</p>}
      {settings.source === 'reminders' && state.access !== 'unsupported' && <SetupNotice state={state} compact />}

      {settings.source === 'reminders' && state.access === 'granted' && (
        <SettingsSection title={t('settings.todos.lists')} description={t('settings.todos.listsDesc')}>
          <SettingsCard>
            <fieldset className="flex flex-col gap-1 px-4 py-3">
              <legend className="sr-only">{t('settings.todos.lists')}</legend>
              {remindersLists.length === 0 && <p className="text-label text-secondary">{t('settings.todos.noLists')}</p>}
              {remindersLists.map(l => (
                <label key={l.id} className="flex min-h-9 items-center gap-3 text-label text-foreground">
                  <input type="checkbox" checked={settings.lists.includes(l.id)} onChange={e => toggleList(l.id, e.target.checked)} className="size-4 accent-[var(--accent-solid)]" />
                  {l.color && <span aria-hidden className="size-2.5 rounded-full" style={{ background: l.color }} />}
                  {l.title}
                </label>
              ))}
            </fieldset>
            {picked.length > 1 && (
              <SettingsMenuSelectRow
                inCard
                label={t('settings.todos.defaultList')}
                value={settings.defaultList ?? picked[0]!.id}
                onValueChange={value => void save({ defaultList: value })}
                options={picked.map(l => ({ value: l.id, label: l.title }))}
              />
            )}
          </SettingsCard>
        </SettingsSection>
      )}

      <SettingsSection title={t('settings.todos.look')}>
        <SettingsCard>
          <SettingsToggle
            inCard
            label={t('settings.todos.pictureBehind')}
            description={t('settings.todos.pictureBehindDesc')}
            checked={settings.pictureBehind}
            onCheckedChange={checked => void save({ pictureBehind: checked })}
          />
        </SettingsCard>
      </SettingsSection>
    </SettingsPage>
  )
}
