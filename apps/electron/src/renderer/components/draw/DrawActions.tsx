/**
 * Actions on the selection that make something new: boolean operations, and export to SVG and PNG.
 *
 * Exports go through the core's exportSvg, so an exported frame carries its label and description
 * (or aria-hidden when decorative). Text is laid out here first, with the same wrapping the canvas
 * shows, and images are inlined as data URLs, so a file looks right outside Smith. A PNG is that
 * SVG drawn onto a canvas at 1×, 2× or 3×.
 *
 * Saving uses a download link: in the app window Electron shows the save dialog for it.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Glyph } from '@craft-agent/ui'
import { booleanShapes, checkDrawing, exportHtml, exportSvg, getNode, isShape, subtree, type BooleanOp, type Drawing, type TextNode } from '@craft-agent/draw'
import { Button } from '@/components/ui/button'
import type { DrawingEditor } from './useDrawingEditor'
import { layoutText } from './text-layout'

const BOOLEANS = [['union', 'union'], ['subtract', 'subtract'], ['intersect', 'intersect'], ['exclude', 'exclude']] as const satisfies readonly (readonly [BooleanOp, string])[]

export function BooleanButtons({ editor }: { editor: DrawingEditor }) {
  const { t } = useTranslation()
  const { doc, selection, commit, select, announce } = editor
  const shapes = selection.filter(id => {
    const n = getNode(doc, id)
    return n && isShape(n) && !n.locked
  })
  if (shapes.length < 2) return null
  const run = (op: BooleanOp) => {
    const result = booleanShapes(doc, shapes, op, t(`draw.boolean.${op}`))
    if (!result.id) {
      toast(t('draw.boolean.empty'))
      return
    }
    if (commit(result.ops, t(`draw.boolean.${op}`))) {
      select([result.id])
      announce(t('draw.boolean.done', { op: t(`draw.boolean.${op}`), count: shapes.length }))
    }
  }
  return (
    <div role="toolbar" aria-label={t('draw.boolean.tools')} className="flex flex-wrap gap-1">
      {BOOLEANS.map(([op, glyph]) => (
        <Button key={op} type="button" variant="ghost" size="sm" className="size-8 p-0" onClick={() => run(op)}
          aria-label={t(`draw.boolean.${op}`)} title={t(`draw.boolean.${op}Hint`)}>
          <Glyph name={glyph} className="size-4" />
        </Button>
      ))}
    </div>
  )
}

/** Measured lines for every text layer inside the exported layers */
function measuredLines(doc: Drawing, ids: readonly string[]): Record<string, string[]> {
  const lines: Record<string, string[]> = {}
  for (const id of ids) for (const n of subtree(doc, id)) if (n.type === 'text') lines[n.id] = layoutText(n as TextNode).lines
  return lines
}

export function svgFor(doc: Drawing, id: string, assets: Record<string, string | undefined>): string {
  return exportSvg(doc, id, { assetHref: a => assets[a], lines: measuredLines(doc, [id]) })
}

function fileName(name: string, ext: string): string {
  const base = name.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 80) || 'drawing'
  return `${base}.${ext}`
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export async function svgToPng(svg: string, scale: number): Promise<Blob> {
  const img = new Image()
  // A data URL, not a blob URL: the app's Content Security Policy allows data: images only
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve()
    img.onerror = () => reject(new Error('The SVG could not be drawn'))
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.width * scale))
  canvas.height = Math.max(1, Math.round(img.height * scale))
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)
  ctx.drawImage(img, 0, 0)
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('PNG failed'))), 'image/png'))
}

export function ExportSection({ editor, ids }: { editor: DrawingEditor; ids: string[] }) {
  const { t } = useTranslation()
  const { doc, assets, announce } = editor
  const [scale, setScale] = React.useState(2)
  const [busy, setBusy] = React.useState(false)
  const id = ids.length === 1 ? ids[0]! : null
  const node = id ? getNode(doc, id) : undefined
  const issues = React.useMemo(() => (id ? checkDrawing(doc).filter(i => subtree(doc, id).some(n => n.id === i.id)) : []), [doc, id])
  if (!node || !id) return null

  const html = () => exportHtml(doc, id, { assetHref: a => assets[a], lang: document.documentElement.lang || 'en' })

  const exportAs = async (kind: 'svg' | 'png' | 'html') => {
    setBusy(true)
    try {
      if (kind === 'html') {
        download(new Blob([html().document], { type: 'text/html' }), fileName(node.name, 'html'))
        announce(t('draw.export.done', { name: node.name, kind: 'HTML' }))
        return
      }
      const svg = svgFor(doc, id, assets)
      if (kind === 'svg') download(new Blob([svg], { type: 'image/svg+xml' }), fileName(node.name, 'svg'))
      else download(await svgToPng(svg, scale), fileName(node.name, 'png'))
      announce(t('draw.export.done', { name: node.name, kind: kind.toUpperCase() }))
    } catch (err) {
      toast.error(t('draw.export.failed'), { description: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(false)
    }
  }

  const copy = async (what: 'svg' | 'html' | 'css' = 'svg') => {
    try {
      const text = what === 'svg' ? svgFor(doc, id, assets) : what === 'html' ? html().html : html().css
      await navigator.clipboard.writeText(text)
      const message = t(`draw.export.copied${what === 'svg' ? '' : what === 'html' ? 'Html' : 'Css'}`)
      toast(message)
      announce(message)
    } catch (err) {
      toast.error(t('draw.export.failed'), { description: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <section aria-labelledby="draw-export-heading" className="border-b border-subtle px-4 py-3">
      <h3 id="draw-export-heading" className="mb-2 text-label-sm font-semibold text-secondary">{t('draw.export.title')}</h3>
      {issues.length > 0 && (
        <p className="mb-2 flex items-start gap-1.5 text-caption text-secondary">
          <Glyph name="warning" className="mt-0.5 size-3.5 shrink-0" />
          {t('draw.export.issues', { count: issues.length })}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => exportAs('svg')}>
          <Glyph name="download" className="size-3.5" /> {t('draw.export.svg')}
        </Button>
        <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => exportAs('png')}>
          <Glyph name="download" className="size-3.5" /> {t('draw.export.png')}
        </Button>
        <label className="flex items-center gap-1 text-label-sm text-secondary">
          <span className="sr-only">{t('draw.export.scale')}</span>
          <select value={scale} onChange={e => setScale(Number(e.target.value))} aria-label={t('draw.export.scale')}
            className="h-7 rounded-md border border-control bg-background px-1.5 text-label-sm outline-none focus-visible:ring-2 focus-visible:ring-focus">
            {[1, 2, 3].map(s => <option key={s} value={s}>{s}×</option>)}
          </select>
        </label>
        <Button type="button" size="sm" variant="ghost" onClick={() => copy('svg')}>
          <Glyph name="copy" className="size-3.5" /> {t('draw.export.copySvg')}
        </Button>
      </div>
      {node.type === 'frame' && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => exportAs('html')}>
            <Glyph name="download" className="size-3.5" /> {t('draw.export.html')}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => copy('html')}>
            <Glyph name="code" className="size-3.5" /> {t('draw.export.copyHtml')}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => copy('css')}>
            <Glyph name="code" className="size-3.5" /> {t('draw.export.copyCss')}
          </Button>
        </div>
      )}
    </section>
  )
}

/** Reads an image file the person picked, stores it with the drawing and returns its asset name and size */
export async function importImage(workspaceId: string, slug: string, file: File): Promise<{ asset: string; width: number; height: number; dataUrl: string }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'))
    reader.readAsDataURL(file)
  })
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  const asset = await window.electronAPI.addDrawingAsset(workspaceId, slug, base64)
  const size = await new Promise<{ width: number; height: number }>(resolve => {
    const img = new Image()
    img.onload = () => resolve({ width: img.naturalWidth || 200, height: img.naturalHeight || 200 })
    img.onerror = () => resolve({ width: 200, height: 200 })
    img.src = dataUrl
  })
  return { asset, ...size, dataUrl }
}

/** Opens the file chooser for one image; null when the person closes it without choosing */
export function chooseImageFile(accept = 'image/png,image/jpeg,image/gif,image/webp'): Promise<File | null> {
  return new Promise(resolve => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true })
    input.addEventListener('cancel', () => resolve(null), { once: true })
    input.click()
  })
}
