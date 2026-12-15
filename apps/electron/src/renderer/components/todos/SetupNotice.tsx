/**
 * What's needed before Reminders tasks can show: access, then lists. Used by the task list,
 * Home's tasks and Settings › Tasks.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { TodosState } from '@smith/shared/todos/types'
import { cn } from '@/lib/utils'
import { routes } from '@/lib/navigate'
import { useNavigation } from '@/contexts/NavigationContext'
import { useTodos } from './useTodos'

export function SetupNotice({ state, compact = false }: { state: TodosState; compact?: boolean }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const { setState } = useTodos()
  const [asking, setAsking] = React.useState(false)
  if (state.settings.source !== 'reminders') return null

  const box = cn('flex flex-wrap items-center gap-3 rounded-xl bg-foreground/[0.04] text-label text-foreground', compact ? 'p-3' : 'p-4')
  const action = 'inline-flex h-9 items-center rounded-full bg-accent-solid px-3.5 text-label font-medium text-on-accent outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 disabled:opacity-60'
  const link = 'rounded-sm font-medium underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-focus'

  if (state.access === 'unsupported') {
    return <p className={box}>{t('todos.setup.unsupported')}</p>
  }
  if (state.access === 'notDetermined') {
    return (
      <div className={box}>
        <span className="flex-1">{t('todos.setup.ask')}</span>
        <button
          type="button"
          className={action}
          disabled={asking}
          onClick={async () => {
            setAsking(true)
            try { setState(await window.electronAPI.requestRemindersAccess()) }
            catch (err) { toast.error(t('todos.setup.askFailed'), { description: err instanceof Error ? err.message : undefined }) }
            finally { setAsking(false) }
          }}
        >
          {t('todos.setup.allow')}
        </button>
      </div>
    )
  }
  if (state.access !== 'granted') {
    return <p className={box}>{t('todos.setup.denied')}</p>
  }
  if (state.settings.lists.length === 0) {
    return (
      <p className={box}>
        <span>{t('todos.setup.pickLists')}</span>
        <a href={`#${routes.view.settings('todos')}`} onClick={e => { e.preventDefault(); navigate(routes.view.settings('todos')) }} className={link}>
          {t('todos.setup.openSettings')}
        </a>
      </p>
    )
  }
  return null
}
