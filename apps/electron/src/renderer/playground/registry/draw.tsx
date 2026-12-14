/**
 * Draw in the playground: the real Home and editor, with `window.electronAPI`'s draw calls answered
 * from memory. Saves go through the same `parseDrawing` check the app's storage uses, so a drawing
 * the editor can't save here couldn't be saved in the app either.
 */

import * as React from 'react'
import type { ComponentEntry } from './types'
import { ActionRegistryProvider } from '@/actions/registry'
import { DrawPage } from '@/components/draw/DrawPage'
import type { DrawNavigationState } from '../../../shared/types'
import { applyOps, createDrawing, make, networkFromSubpaths, parseDrawing, type Drawing, type DrawNode, type Op } from '@craft-agent/draw'
import type { DrawingSummary } from '@craft-agent/shared/drawings/types'

interface Stored {
  drawing: Drawing
  version: number
  updatedAt: string
}

const store = new Map<string, Stored>()
const assets = new Map<string, string>()
const listeners = new Set<(ws: string, list: DrawingSummary[], slug: string | null) => void>()

function summaries(): DrawingSummary[] {
  return [...store.entries()]
    .map(([slug, s]) => ({ slug, name: s.drawing.name, pages: s.drawing.pages.length, layers: Object.keys(s.drawing.nodes).length, updatedAt: s.updatedAt }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

function changed(slug: string | null) {
  for (const l of listeners) l('playground', summaries(), slug)
}

function slugFor(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'drawing'
  let slug = base
  for (let n = 2; store.has(slug); n++) slug = `${base}-${n}`
  return slug
}

/** A sign-in screen and a card, to open on something real */
function sample(): Drawing {
  let doc = createDrawing('Sign-in screen')
  const page = doc.pages[0]!.id
  const ops: Op[] = []
  const frame = make.frame(page, { x: 0, y: 0, width: 390, height: 720, name: 'Sign in' })
  frame.a11y = { label: 'Sign-in screen', description: 'Email and password fields with a sign-in button' }
  ops.push({ type: 'create', nodes: [frame], parent: page, index: 0 })
  doc = applyOps(doc, ops).doc
  const add = (node: DrawNode) => {
    const list = doc.pages.find(pg => pg.id === node.parent)?.children ?? (doc.nodes[node.parent] as { children: string[] }).children
    doc = applyOps(doc, [{ type: 'create', nodes: [node], parent: node.parent, index: list.length }]).doc
  }
  const title = make.text(frame.id, { x: 32, y: 96, width: 326, height: 40, text: 'Welcome back', name: 'Title' })
  title.fontSize = 30
  title.fontWeight = 700
  title.sizing = 'auto-height'
  add(title)
  const sub = make.text(frame.id, { x: 32, y: 144, width: 326, height: 24, text: 'Sign in to pick up where you left off.', name: 'Subtitle' })
  sub.sizing = 'auto-height'
  sub.fills = [{ type: 'solid', color: '#5c5a55', opacity: 1 }]
  add(sub)
  for (const [i, label] of ['Email', 'Password'].entries()) {
    const field = make.rect(frame.id, { x: 32, y: 212 + i * 88, width: 326, height: 48, name: `${label} field` })
    field.radius = 10
    field.fills = [{ type: 'solid', color: '#ffffff', opacity: 1 }]
    field.strokes = [{ paint: { type: 'solid', color: '#8a877f', opacity: 1 }, width: 1, cap: 'butt', join: 'miter', dash: [] }]
    add(field)
    const caption = make.text(frame.id, { x: 32, y: 188 + i * 88, width: 200, height: 20, text: label, name: `${label} label` })
    caption.fontSize = 14
    caption.fontWeight = 600
    add(caption)
  }
  const button = make.rect(frame.id, { x: 32, y: 400, width: 326, height: 52, name: 'Sign-in button' })
  button.radius = 26
  button.fills = [{ type: 'solid', color: '#1f4fd8', opacity: 1 }]
  add(button)
  const label = make.text(frame.id, { x: 32, y: 414, width: 326, height: 24, text: 'Sign in', name: 'Button label' })
  label.align = 'center'
  label.fontWeight = 600
  label.sizing = 'fixed'
  label.fills = [{ type: 'solid', color: '#ffffff', opacity: 1 }]
  add(label)
  const faint = make.text(frame.id, { x: 32, y: 480, width: 326, height: 24, text: 'Forgot your password?', name: 'Forgot link' })
  faint.align = 'center'
  faint.sizing = 'fixed'
  faint.fills = [{ type: 'solid', color: '#b3b0a8', opacity: 1 }]
  add(faint)
  const blob = make.path(page, { x: 470, y: 80, width: 0, height: 0, name: 'Mark' })
  Object.assign(blob, networkFromSubpaths([{ closed: true, points: [
    { x: 60, y: 0, in: { x: -33, y: 0 }, out: { x: 33, y: 0 } },
    { x: 120, y: 60, in: { x: 0, y: -33 }, out: { x: 0, y: 33 } },
    { x: 60, y: 120, in: { x: 33, y: 0 }, out: { x: -33, y: 0 } },
    { x: 0, y: 60, in: { x: 0, y: 33 }, out: { x: 0, y: -33 } },
  ] }]))
  blob.width = 120
  blob.height = 120
  blob.fills = [{ type: 'solid', color: '#e8a33d', opacity: 1 }]
  blob.strokes = []
  add(blob)
  const ring = make.ellipse(page, { x: 530, y: 140, width: 120, height: 120, name: 'Ring' })
  ring.fills = [{ type: 'solid', color: '#2a7d6f', opacity: 1 }]
  add(ring)
  return doc
}

function install() {
  if (store.size === 0) {
    store.set('sign-in-screen', { drawing: sample(), version: 1, updatedAt: new Date(Date.now() - 3_600_000).toISOString() })
    store.set('icon-ideas', { drawing: createDrawing('Icon ideas'), version: 1, updatedAt: new Date(Date.now() - 86_400_000).toISOString() })
  }
  const api = window.electronAPI as unknown as Record<string, unknown>
  api.listDrawings = async () => summaries()
  api.createDrawing = async (_ws: string, name: string) => {
    const slug = slugFor(name)
    const drawing = createDrawing(name)
    store.set(slug, { drawing, version: 1, updatedAt: new Date().toISOString() })
    changed(slug)
    return { slug, drawing, version: '1' }
  }
  api.getDrawing = async (_ws: string, slug: string) => {
    const s = store.get(slug)
    if (!s) throw new Error(`There's no drawing called ${slug}.`)
    return { slug, drawing: s.drawing, version: String(s.version) }
  }
  api.saveDrawing = async (_ws: string, slug: string, drawing: unknown, version: string) => {
    const s = store.get(slug)!
    if (String(s.version) !== version) throw new Error('This drawing changed on disk since it was opened.')
    const parsed = parseDrawing(JSON.parse(JSON.stringify(drawing)))
    if (!parsed.ok) throw new Error(`Draw refused to save an invalid drawing: ${parsed.errors[0]}`)
    const next = { drawing: parsed.drawing, version: s.version + 1, updatedAt: new Date().toISOString() }
    store.set(slug, next)
    ;(window as unknown as { __drawSaves?: number }).__drawSaves = ((window as unknown as { __drawSaves?: number }).__drawSaves ?? 0) + 1
    changed(slug)
    return { slug, version: String(next.version) }
  }
  api.duplicateDrawing = async (_ws: string, slug: string) => {
    const s = store.get(slug)!
    const name = `${s.drawing.name} copy`
    const copy = slugFor(name)
    const drawing = { ...structuredClone(s.drawing), name }
    store.set(copy, { drawing, version: 1, updatedAt: new Date().toISOString() })
    changed(copy)
    return { slug: copy, drawing, version: '1' }
  }
  api.trashDrawing = async (_ws: string, slug: string) => { store.delete(slug); changed(null) }
  api.addDrawingAsset = async (_ws: string, _slug: string, base64: string) => {
    const name = `${(assets.size + 1).toString(16).padStart(16, '0')}.png`
    assets.set(name, `data:image/png;base64,${base64}`)
    return name
  }
  api.readDrawingAsset = async (_ws: string, _slug: string, asset: string) => assets.get(asset) ?? ''
  api.onDrawingsChanged = (cb: (ws: string, list: DrawingSummary[], slug: string | null) => void) => {
    listeners.add(cb)
    return () => listeners.delete(cb)
  }
  ;(window as unknown as { __drawStore?: typeof store }).__drawStore = store
}

function DrawDemo({ view = 'editor' }: { view?: string }) {
  install()
  const navState: DrawNavigationState = view === 'home'
    ? { navigator: 'draw', details: null }
    : { navigator: 'draw', details: { type: 'drawing', slug: view === 'empty' ? 'icon-ideas' : 'sign-in-screen' } }
  return (
    <ActionRegistryProvider>
      <div key={view} data-draw-demo="" className="flex h-[820px] w-[1440px] shrink-0 overflow-hidden rounded-xl bg-background shadow-elev-1">
        <div className="min-w-0 flex-1">
          <DrawPage navState={navState} />
        </div>
      </div>
    </ActionRegistryProvider>
  )
}

export const drawComponents: ComponentEntry[] = [
  {
    id: 'draw-view',
    name: 'Draw',
    category: 'Draw',
    description: 'Draw: the drawings, and the editor with tools, layers, the canvas and the inspector',
    component: DrawDemo,
    layout: 'top',
    previewOverflow: 'visible',
    props: [
      { name: 'view', control: { type: 'select', options: [
        { label: 'Editor: a sign-in screen', value: 'editor' }, { label: 'Editor: an empty drawing', value: 'empty' }, { label: 'Drawings', value: 'home' },
      ] }, defaultValue: 'editor' },
    ],
    variants: [
      { name: 'Editor', props: {} },
      { name: 'Empty drawing', props: { view: 'empty' } },
      { name: 'Drawings', props: { view: 'home' } },
    ],
  },
]
