/**
 * The Code tab, Draw's Dev Mode: the selected layer as the HTML and CSS Draw exports for it
 * (flexbox for auto layout, the element its tag names, its label as alt text), ready to copy.
 * With nothing selected it says so; with several, it shows the first.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Glyph } from '@craft-agent/ui'
import { exportHtml, getNode, topmostOf } from '@craft-agent/draw'
import { Button } from '@/components/ui/button'
import type { DrawingEditor } from './useDrawingEditor'

export function DrawCodePanel({ editor }: { editor: DrawingEditor }) {
  const { t } = useTranslation()
  const ids = topmostOf(editor.doc, editor.selection).filter(id => getNode(editor.doc, id))
  const node = ids[0] ? getNode(editor.doc, ids[0]) : undefined
  const code = React.useMemo(() => {
    if (!node) return null
    try {
      return exportHtml(editor.doc, node.id, { assetHref: a => editor.assets[a], lang: document.documentElement.lang || 'en' })
    } catch {
      return null
    }
  }, [editor.doc, editor.assets, node])

  if (!node) return <p className="px-4 py-3 text-label text-secondary">{t('draw.code.nothing')}</p>
  if (!code) return <p className="px-4 py-3 text-label text-secondary">{t('draw.code.cant')}</p>

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast(t('draw.code.copied', { what }))
    } catch {
      toast.error(t('draw.code.copyFailed'))
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto">
      <p className="border-b border-subtle px-4 py-3 text-label font-semibold">{t('draw.code.for', { name: node.name })}</p>
      {([['html', code.html, 'HTML'], ['css', code.css.split('\n\n').slice(1).join('\n\n') || code.css, 'CSS']] as const).map(([key, text, what]) => (
        <section key={key} aria-labelledby={`draw-code-${key}`} className="border-b border-subtle px-4 py-3">
          <div className="mb-2 flex items-center justify-between">
            <h3 id={`draw-code-${key}`} className="text-label-sm font-semibold text-secondary">{what}</h3>
            <Button type="button" size="sm" variant="ghost" onClick={() => void copy(text, what)} aria-label={t('draw.code.copyWhat', { what })}>
              <Glyph name="copy" className="size-3.5" /> {t('draw.code.copy')}
            </Button>
          </div>
          <pre tabIndex={0} aria-label={what} className="max-h-[40vh] overflow-auto whitespace-pre rounded-md bg-sunken p-2.5 font-mono text-caption outline-none focus-visible:ring-2 focus-visible:ring-focus">{text}</pre>
        </section>
      ))}
    </div>
  )
}
