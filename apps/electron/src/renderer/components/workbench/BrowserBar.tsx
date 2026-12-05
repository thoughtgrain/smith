/**
 * The browser round trip, in the project view's header (docs/workbench/plan.md → step 7):
 *
 * - **Open in browser** starts the project's dev server and shows its page in a browser pane.
 * - **Pick from page** lets me click an element on that page; Workbench finds the layer that
 *   rendered it and selects it on the canvas (opening its file when it's another one). When a few
 *   layers fit about equally, it lists them so I choose.
 *
 * An edit then goes to the source as usual, and the dev server's hot reload shows it on the page.
 * While picking, the page takes the next click (Escape in the page cancels); Workbench checks for
 * the pick every PICK_POLL_MS, for up to PICK_TIMEOUT_MS.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import type { CaptureMatch } from '@craft-agent/workbench/canvas'
import { Button } from '@/components/ui/button'

export const PICK_POLL_MS = 700
export const PICK_TIMEOUT_MS = 3 * 60_000

interface Props {
  projectId: string
  /** A layer was picked on the page: select it (opening its file if needed) */
  onPicked: (match: CaptureMatch) => void
}

type Pick =
  | { state: 'idle' }
  | { state: 'picking' }
  | { state: 'choose'; tag: string; text: string; candidates: CaptureMatch[] }
  | { state: 'none'; tag: string; text: string }

export function BrowserBar({ projectId, onPicked }: Props) {
  const { t } = useTranslation()
  const [url, setUrl] = React.useState<string | null>(null)
  const [opening, setOpening] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [pick, setPick] = React.useState<Pick>({ state: 'idle' })

  React.useEffect(() => {
    let live = true
    setUrl(null)
    window.electronAPI.getWorkbenchBrowserStatus(projectId).then(s => { if (live) setUrl(s.url) }, () => undefined)
    return () => { live = false }
  }, [projectId])

  const open = async () => {
    setOpening(true)
    setError(null)
    try {
      setUrl((await window.electronAPI.openWorkbenchBrowser(projectId)).url)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setOpening(false)
    }
  }

  // While picking, ask the page for the pick until there is one, it's cancelled, or time's up
  React.useEffect(() => {
    if (pick.state !== 'picking') return
    let live = true
    const started = Date.now()
    const timer = setInterval(async () => {
      if (Date.now() - started > PICK_TIMEOUT_MS) {
        void window.electronAPI.stopWorkbenchPick(projectId)
        if (live) setPick({ state: 'idle' })
        return
      }
      try {
        const r = await window.electronAPI.readWorkbenchPick(projectId)
        if (!live) return
        if (r.status === 'cancelled') setPick({ state: 'idle' })
        if (r.status !== 'picked') return
        if (r.best) {
          setPick({ state: 'idle' })
          onPicked(r.best)
        } else if (r.candidates.length) {
          setPick({ state: 'choose', tag: r.tag, text: r.text, candidates: r.candidates })
        } else {
          setPick({ state: 'none', tag: r.tag, text: r.text })
        }
      } catch (err) {
        if (live) { setError(err instanceof Error ? err.message : String(err)); setPick({ state: 'idle' }) }
      }
    }, PICK_POLL_MS)
    return () => { live = false; clearInterval(timer) }
  }, [pick.state, projectId, onPicked])

  const startPick = async () => {
    setError(null)
    try {
      await window.electronAPI.startWorkbenchPick(projectId)
      setPick({ state: 'picking' })
      if (!url) setUrl((await window.electronAPI.getWorkbenchBrowserStatus(projectId)).url)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const cancelPick = () => {
    void window.electronAPI.stopWorkbenchPick(projectId)
    setPick({ state: 'idle' })
  }

  return (
    <div className="relative flex items-center gap-1">
      {url ? (
        <Button size="sm" variant="ghost" onClick={() => void open()} title={url}>
          <Glyph name="globe" className="size-3.5" /> {t('workbench.browser.show')}
        </Button>
      ) : (
        <Button size="sm" variant="ghost" onClick={() => void open()} disabled={opening}>
          <Glyph name="globe" className="size-3.5" /> {opening ? t('workbench.browser.starting') : t('workbench.browser.open')}
        </Button>
      )}
      {pick.state === 'picking' ? (
        <Button size="sm" variant="secondary" onClick={cancelPick} aria-describedby="wb-pick-status">
          {t('workbench.browser.stopPicking')}
        </Button>
      ) : (
        <Button size="sm" variant="ghost" onClick={() => void startPick()} title={t('workbench.browser.pickHint')}>
          <Glyph name="pointer" className="size-3.5" /> {t('workbench.browser.pick')}
        </Button>
      )}
      <span id="wb-pick-status" role="status" className="sr-only">
        {pick.state === 'picking' ? t('workbench.browser.picking') : ''}
      </span>

      {(error || pick.state === 'choose' || pick.state === 'none') && (
        <div role="dialog" aria-labelledby="wb-pick-title" className="absolute right-0 top-full z-20 mt-1 w-80 rounded-md bg-raised p-3 text-caption shadow-elev-2">
          {error ? (
            <p id="wb-pick-title" role="alert" className="text-destructive">{error}</p>
          ) : pick.state === 'none' ? (
            <p id="wb-pick-title" className="text-secondary">{t('workbench.browser.noMatch', { tag: pick.tag, text: pick.text })}</p>
          ) : pick.state === 'choose' ? (
            <>
              <p id="wb-pick-title" className="text-secondary">{t('workbench.browser.choose', { tag: pick.tag })}</p>
              <ul className="mt-1.5 flex flex-col">
                {pick.candidates.map(c => (
                  <li key={`${c.file}-${c.nodeId}`}>
                    <button
                      type="button"
                      onClick={() => { setPick({ state: 'idle' }); onPicked(c) }}
                      className="w-full rounded-sm px-2 py-1 text-left font-mono text-label-sm outline-none hover:bg-fill-hover focus-visible:ring-2 focus-visible:ring-focus"
                    >
                      {c.file}:{c.line}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <Button size="sm" variant="ghost" className="mt-1.5" onClick={() => { setError(null); setPick({ state: 'idle' }) }}>
            {t('workbench.queue.dismiss')}
          </Button>
        </div>
      )}
    </div>
  )
}
