/**
 * When a chat tied to a task is marked Done, ask whether the task is done too. It never ticks a
 * task by itself: one toast per open task, with "Tick it off" and "Keep it". The toast stays until
 * it's answered (no time limit to beat, WCAG 2.2.1), and sonner announces it to screen readers.
 *
 * It watches the session list rather than one status control, so Done set anywhere counts: the
 * chat header, the board, a keyboard shortcut or the agent. Statuses seen when the app starts
 * are only remembered, never asked about.
 */

import * as React from 'react'
import { useAtomValue } from 'jotai'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { sessionMetaMapAtom } from '@/atoms/sessions'
import { reloadTodos } from './useTodos'

const DONE_STATUS = 'done'
/** Most tasks asked about for one chat at once */
const ASK_MAX = 3

export function ChatDoneWatcher() {
  const { t } = useTranslation()
  const metas = useAtomValue(sessionMetaMapAtom)
  const seen = React.useRef(new Map<string, string | undefined>())

  React.useEffect(() => {
    const finished: string[] = []
    for (const [id, meta] of metas) {
      const status = meta.sessionStatus
      if (seen.current.has(id) && seen.current.get(id) !== DONE_STATUS && status === DONE_STATUS) finished.push(id)
      seen.current.set(id, status)
    }
    for (const sessionId of finished) {
      void window.electronAPI.todosForSession(sessionId).then(todos => {
        for (const todo of todos.slice(0, ASK_MAX)) {
          toast(t('todos.chat.doneAsk', { title: todo.title }), {
            id: `todo-done-${todo.source}:${todo.id}`,
            description: t('todos.chat.doneWhy'),
            className: 'toast-question',
            duration: Infinity,
            action: {
              label: t('todos.chat.tickOff'),
              onClick: () => {
                void window.electronAPI.updateTodo({ id: todo.id, source: todo.source }, { completed: true })
                  .then(() => reloadTodos())
                  .catch(err => toast.error(t('todos.saveFailed'), { description: err instanceof Error ? err.message : undefined }))
              },
            },
            cancel: { label: t('todos.chat.keep'), onClick: () => {} },
          })
        }
      }).catch(err => console.warn('[Tasks] Could not read the tasks tied to a chat:', err))
    }
  }, [metas, t])

  return null
}
