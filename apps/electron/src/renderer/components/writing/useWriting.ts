/**
 * The Writing view's data hooks: the library list, and one open draft with autosave.
 *
 * Saving never writes blind (writing/library.ts): every save carries the hash of the version it
 * started from. If the file changed on disk in between, the save comes back as a conflict, the
 * autosave stops, and the page asks which version to keep. A change on disk while there are no
 * unsaved edits is simply reloaded.
 */

import * as React from 'react'
import type { WritingChangedEvent, WritingLibrary } from '@craft-agent/shared/writing/types'

export const AUTOSAVE_DELAY_MS = 800

/** Whether a change event concerns this draft (an event without paths concerns everything) */
export function changeAffects(event: WritingChangedEvent, path: string): boolean {
  return !event.paths || event.paths.length === 0 || event.paths.includes(path)
}

/** The first line of a new daily note: its date, written out, in the reader's language */
export function dayTitle(day: string, locale?: string): string {
  const [y, m, d] = day.split('-').map(Number)
  const date = new Date(y!, (m ?? 1) - 1, d ?? 1)
  return date.toLocaleDateString(locale, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
}

export function useWritingLibrary(): { library: WritingLibrary | null; error: string | null; reload(): void } {
  const [library, setLibrary] = React.useState<WritingLibrary | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const load = React.useCallback(() => {
    window.electronAPI.getWritingLibrary()
      .then(lib => { setLibrary(lib); setError(null) })
      .catch(err => setError(err instanceof Error ? err.message : String(err)))
  }, [])
  React.useEffect(() => {
    load()
    return window.electronAPI.onWritingChanged(() => load())
  }, [load])
  return { library, error, reload: load }
}

export type DraftStatus = 'loading' | 'saved' | 'unsaved' | 'saving' | 'conflict' | 'error'

export interface DraftState {
  text: string
  status: DraftStatus
  /** The file isn't on disk yet (a day without a note); the first save creates it */
  missing: boolean
  conflict: { content: string | null; hash: string | null } | null
  error: string | null
  savedAt: number | null
}

export function useDraft(path: string, newFileText: () => string) {
  const [state, setState] = React.useState<DraftState>({ text: '', status: 'loading', missing: false, conflict: null, error: null, savedAt: null })
  const base = React.useRef<string | null>(null)
  const saved = React.useRef<string>('')
  const latest = React.useRef<string>('')
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const inFlight = React.useRef(false)
  const stopped = React.useRef(false)
  const conflictHash = React.useRef<string | null>(null)
  const newText = React.useRef(newFileText)
  newText.current = newFileText

  const load = React.useCallback(async () => {
    try {
      const file = await window.electronAPI.readWritingFile(path)
      const text = file ? file.content : newText.current()
      base.current = file ? file.hash : null
      saved.current = file ? file.content : text
      latest.current = text
      stopped.current = false
      setState({ text, status: 'saved', missing: !file, conflict: null, error: null, savedAt: file?.modifiedAt ?? null })
    } catch (err) {
      setState(s => ({ ...s, status: 'error', error: err instanceof Error ? err.message : String(err) }))
    }
  }, [path])

  const save = React.useCallback(async (): Promise<void> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    if (stopped.current || inFlight.current) return
    const text = latest.current
    if (text === saved.current && base.current !== null) return
    inFlight.current = true
    setState(s => ({ ...s, status: 'saving' }))
    try {
      const result = await window.electronAPI.writeWritingFile(path, text, base.current)
      if (result.ok) {
        base.current = result.hash
        saved.current = text
        const dirty = latest.current !== text
        setState(s => ({ ...s, status: dirty ? 'unsaved' : 'saved', missing: false, savedAt: result.modifiedAt }))
        if (dirty) timer.current = setTimeout(() => void save(), AUTOSAVE_DELAY_MS)
      } else {
        stopped.current = true
        conflictHash.current = result.conflict.hash
        setState(s => ({ ...s, status: 'conflict', conflict: result.conflict }))
      }
    } catch (err) {
      setState(s => ({ ...s, status: 'error', error: err instanceof Error ? err.message : String(err) }))
    } finally {
      inFlight.current = false
    }
  }, [path])

  const edit = React.useCallback((text: string) => {
    latest.current = text
    setState(s => ({ ...s, text, status: s.status === 'conflict' ? 'conflict' : 'unsaved' }))
    if (stopped.current) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => void save(), AUTOSAVE_DELAY_MS)
  }, [save])

  /** Keep mine: write my text over the version on disk, now that I've seen there is one */
  const keepMine = React.useCallback(async () => {
    base.current = conflictHash.current
    setState(s => ({ ...s, conflict: null, status: 'unsaved' }))
    stopped.current = false
    await save()
  }, [save])

  /** Use theirs: drop my unsaved text and load the version on disk */
  const useTheirs = React.useCallback(async () => {
    stopped.current = false
    await load()
  }, [load])

  // Load per path; save what's pending when leaving it
  React.useEffect(() => {
    void load()
    return () => {
      if (timer.current) clearTimeout(timer.current)
      if (!stopped.current && latest.current !== saved.current) {
        void window.electronAPI.writeWritingFile(path, latest.current, base.current).catch(() => {})
      }
    }
  }, [path, load])

  // A change on disk: reload when nothing is unsaved; otherwise the next save finds the conflict
  React.useEffect(() => window.electronAPI.onWritingChanged(event => {
    if (!changeAffects(event, path) || inFlight.current) return
    if (latest.current !== saved.current) return
    void window.electronAPI.readWritingFile(path).then(file => {
      if (!file || file.hash === base.current || latest.current !== saved.current) return
      base.current = file.hash
      saved.current = file.content
      latest.current = file.content
      setState(s => ({ ...s, text: file.content, missing: false, savedAt: file.modifiedAt }))
    }).catch(() => {})
  }), [path])

  return { ...state, edit, save, keepMine, useTheirs }
}
