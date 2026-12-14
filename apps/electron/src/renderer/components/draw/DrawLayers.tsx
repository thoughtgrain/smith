/**
 * Pages and layers: the accessible copy of the canvas.
 *
 * Layers follow the ARIA tree pattern (one item in the tab order, focus follows selection), with
 * the front-most layer at the top, as in other design tools. Up and Down move, Right opens a
 * container or goes into it, Left closes it or goes to its parent, Home and End jump, a letter
 * finds the next layer starting with it, F2 renames, Shift or Cmd with a click adds to the
 * selection. Hiding and locking are on each row's buttons and on Shift-Cmd-H and Shift-Cmd-L.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import { childrenOf, createPage, getNode, getPage, isContainer, moveLayers, type Drawing, type DrawNode } from '@craft-agent/draw'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { DrawingEditor } from './useDrawingEditor'
import { describeLayer } from './describe'

export const TYPE_GLYPH = {
  frame: 'frame', group: 'group', rect: 'square', ellipse: 'circle', path: 'pen-nib', text: 'text', image: 'image',
} as const

/** Where a drag in the tree would put the layers */
interface Drop {
  rowId: string
  where: 'above' | 'below' | 'inside'
  parent: string
  index: number
}

interface Row {
  node: DrawNode
  depth: number
  parent: string
  position: number
  siblings: number
}

/** Visible rows, front-most first, opening only expanded containers */
function rows(doc: Drawing, ids: string[], expanded: Set<string>, depth: number, parent: string): Row[] {
  const out: Row[] = []
  const front = [...ids].reverse()
  front.forEach((id, i) => {
    const node = getNode(doc, id)
    if (!node) return
    out.push({ node, depth, parent, position: i + 1, siblings: front.length })
    if (isContainer(node) && expanded.has(id)) out.push(...rows(doc, node.children, expanded, depth + 1, id))
  })
  return out
}

function InlineName({ value, label, onDone }: { value: string; label: string; onDone: (name: string | null) => void }) {
  const [text, setText] = React.useState(value)
  return (
    <input
      autoFocus
      aria-label={label}
      value={text}
      onChange={e => setText(e.target.value)}
      onFocus={e => e.target.select()}
      onBlur={() => onDone(text.trim() || null)}
      onClick={e => e.stopPropagation()}
      onKeyDown={e => {
        e.stopPropagation()
        if (e.key === 'Enter') onDone(text.trim() || null)
        if (e.key === 'Escape') onDone(null)
      }}
      className="h-6 min-w-0 flex-1 rounded-sm border border-control bg-background px-1 text-label outline-none focus-visible:ring-2 focus-visible:ring-focus"
    />
  )
}

export function DrawPages({ editor }: { editor: DrawingEditor }) {
  const { t } = useTranslation()
  const { doc, pageId, setPageId, commit } = editor
  const [renaming, setRenaming] = React.useState<string | null>(null)

  const add = () => {
    const page = createPage(t('draw.pages.newName', { n: doc.pages.length + 1 }))
    if (commit([{ type: 'page.create', page, index: doc.pages.length }], t('draw.action.addPage'))) setPageId(page.id)
  }

  const remove = (id: string) => {
    const page = getPage(doc, id)
    if (!page || doc.pages.length === 1) return
    const ops = [...page.children].reverse().map(c => ({ type: 'delete' as const, id: c }))
    if (commit([...ops, { type: 'page.delete', id }], t('draw.action.deletePage'))) {
      setPageId(doc.pages.find(p => p.id !== id)!.id)
      editor.announce(t('draw.pages.deleted', { name: page.name }))
    }
  }

  return (
    <section aria-labelledby="draw-pages-heading" className="border-b border-subtle pb-1">
      <div className="flex h-9 items-center justify-between px-3">
        <h2 id="draw-pages-heading" className="text-label-sm font-semibold text-secondary">{t('draw.pages.title')}</h2>
        <Button type="button" size="sm" variant="ghost" className="size-6 p-0" onClick={add} aria-label={t('draw.pages.add')} title={t('draw.pages.add')}>
          <Glyph name="plus" className="size-3.5" />
        </Button>
      </div>
      <ul className="flex flex-col">
        {doc.pages.map(p => (
          <li key={p.id} className="group mx-1.5 flex h-7 items-center gap-1 rounded-md pr-1 text-label hover:bg-fill-hover">
            {renaming === p.id ? (
              <InlineName
                value={p.name}
                label={t('draw.pages.renameField')}
                onDone={name => {
                  setRenaming(null)
                  if (name && name !== p.name) commit([{ type: 'page.set', id: p.id, props: { name } }], t('draw.action.renamePage'))
                }}
              />
            ) : (
              <button
                type="button"
                aria-current={p.id === pageId ? 'page' : undefined}
                onClick={() => setPageId(p.id)}
                onDoubleClick={() => setRenaming(p.id)}
                onKeyDown={e => { if (e.key === 'F2') { e.preventDefault(); setRenaming(p.id) } }}
                className={cn(
                  'flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-focus',
                  p.id === pageId ? 'font-medium text-foreground' : 'text-secondary',
                )}
              >
                {p.id === pageId && <Glyph name="check" className="size-3.5 shrink-0" />}
                <span className={cn('truncate', p.id !== pageId && 'pl-5')}>{p.name}</span>
              </button>
            )}
            {doc.pages.length > 1 && renaming !== p.id && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="size-6 shrink-0 p-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                onClick={() => remove(p.id)}
                aria-label={t('draw.pages.deleteNamed', { name: p.name })}
                title={t('draw.pages.delete')}
              >
                <Glyph name="trash" className="size-3.5" />
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

export function DrawLayers({ editor }: { editor: DrawingEditor }) {
  const { t } = useTranslation()
  const { doc, pageId, selection, select, commit } = editor
  const page = getPage(doc, pageId)!
  const [expanded, setExpanded] = React.useState<Set<string>>(() => new Set(page.children.filter(id => getNode(doc, id)?.type === 'frame')))
  const [renaming, setRenaming] = React.useState<string | null>(null)
  const items = React.useRef(new Map<string, HTMLLIElement>())
  const focusOnSelect = React.useRef(false)
  const [drop, setDrop] = React.useState<Drop | null>(null)
  const dragged = React.useRef(false)

  // What's selected on the canvas is always visible here
  React.useEffect(() => {
    const up: string[] = []
    for (const id of selection) {
      let parent = getNode(doc, id)?.parent
      while (parent && getNode(doc, parent)) {
        up.push(parent)
        parent = getNode(doc, parent)!.parent
      }
    }
    if (up.length) setExpanded(prev => (up.every(id => prev.has(id)) ? prev : new Set([...prev, ...up])))
  }, [selection, doc])

  const visible = React.useMemo(() => rows(doc, page.children, expanded, 1, page.id), [doc, page, expanded])
  const active = visible.find(r => selection.includes(r.node.id))?.node.id ?? visible[0]?.node.id ?? null

  React.useEffect(() => {
    if (!active) return
    const el = items.current.get(active)
    if (focusOnSelect.current) {
      focusOnSelect.current = false
      el?.focus()
    } else {
      el?.scrollIntoView({ block: 'nearest' })
    }
  }, [active])

  function go(id: string | undefined) {
    if (!id) return
    focusOnSelect.current = true
    select([id])
    const node = getNode(doc, id)
    if (node) editor.announce(describeLayer(t, doc, node))
  }

  function toggle(id: string, open?: boolean) {
    setExpanded(prev => {
      const next = new Set(prev)
      if (open ?? !prev.has(id)) next.add(id)
      else next.delete(id)
      return next
    })
  }

  function setFlag(node: DrawNode, flag: 'visible' | 'locked') {
    const value = !node[flag]
    commit([{ type: 'set', id: node.id, props: { [flag]: value } }], flag === 'visible' ? t('draw.action.visibility') : t('draw.action.lock'))
    editor.announce(t(flag === 'visible' ? (value ? 'draw.layers.shown' : 'draw.layers.hidden') : (value ? 'draw.layers.locked' : 'draw.layers.unlocked'), { name: node.name }))
  }

  /**
   * Where a drag over the tree would put the layers: in front of or behind the row under the
   * pointer (its top or bottom quarter), or inside it when it's a container (the middle).
   */
  function dropAt(y: number, moving: Set<string>): Drop | null {
    for (const row of visible) {
      const el = items.current.get(row.node.id)
      const box = el?.getBoundingClientRect()
      if (!box || y < box.top || y > box.bottom) continue
      if (moving.has(row.node.id)) return null
      const share = (y - box.top) / Math.max(box.height, 1)
      const node = row.node
      const container = isContainer(node)
      const siblings = childrenOf(doc, row.parent) ?? []
      const at = siblings.indexOf(row.node.id)
      if (container && share > 0.25 && share < 0.75) {
        return { rowId: node.id, where: 'inside', parent: node.id, index: node.children.length }
      }
      // The list runs front to back, so above a row is in front of it (one higher in children)
      return share < 0.5
        ? { rowId: row.node.id, where: 'above', parent: row.parent, index: at + 1 }
        : { rowId: row.node.id, where: 'below', parent: row.parent, index: at }
    }
    return null
  }

  /** Drag rows to reorder them, or into a frame or group; Escape cancels */
  function startDrag(e: React.PointerEvent, row: Row) {
    if (e.button !== 0 || renaming || (e.target as HTMLElement).closest('button')) return
    const startY = e.clientY
    const ids = selection.includes(row.node.id) ? selection : [row.node.id]
    const moving = new Set(ids)
    let live = false
    let target: Drop | null = null
    const move = (ev: PointerEvent) => {
      if (!live && Math.abs(ev.clientY - startY) < 4) return
      live = true
      dragged.current = true
      target = dropAt(ev.clientY, moving)
      setDrop(target)
    }
    const end = (commitIt: boolean) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('keydown', key, true)
      setDrop(null)
      // Any click this release makes comes first; after it, clicks select again
      if (live) setTimeout(() => { dragged.current = false }, 0)
      if (!live || !commitIt || !target) return
      const ops = moveLayers(doc, ids, target.parent, target.index)
      if (ops.length && commit(ops, t('draw.action.reorder'))) {
        const into = getNode(doc, target.parent)?.name ?? getPage(doc, target.parent)?.name ?? ''
        editor.announce(t('draw.layers.movedInto', { count: ids.length, name: into }))
      }
    }
    const up = () => end(true)
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.stopPropagation(); end(false) } }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('keydown', key, true)
  }

  function onKeyDown(e: React.KeyboardEvent, row: Row) {
    if (renaming) return
    const i = visible.findIndex(r => r.node.id === row.node.id)
    const kids = isContainer(row.node) && row.node.children.length > 0
    switch (e.key) {
      case 'ArrowDown': go(visible[i + 1]?.node.id); break
      case 'ArrowUp': go(visible[i - 1]?.node.id); break
      case 'Home': go(visible[0]?.node.id); break
      case 'End': go(visible[visible.length - 1]?.node.id); break
      case 'ArrowRight':
        if (!kids) return
        if (!expanded.has(row.node.id)) toggle(row.node.id, true)
        else go(visible[i + 1]?.node.id)
        break
      case 'ArrowLeft':
        if (kids && expanded.has(row.node.id)) toggle(row.node.id, false)
        else if (getNode(doc, row.parent)) go(row.parent)
        break
      case 'F2': setRenaming(row.node.id); break
      case 'Enter':
      case ' ':
        if (kids) toggle(row.node.id)
        break
      default: {
        if (e.key.length !== 1 || e.metaKey || e.ctrlKey || e.altKey) return
        const ch = e.key.toLowerCase()
        const order = [...visible.slice(i + 1), ...visible.slice(0, i + 1)]
        go(order.find(r => r.node.name.toLowerCase().startsWith(ch))?.node.id)
      }
    }
    e.preventDefault()
  }

  return (
    <section aria-labelledby="draw-layers-heading" className="flex min-h-0 flex-1 flex-col">
      <h2 id="draw-layers-heading" className="flex h-9 shrink-0 items-center px-3 text-label-sm font-semibold text-secondary">{t('draw.layers.title')}</h2>
      {visible.length === 0 ? (
        <p className="px-3 py-1 text-caption text-tertiary">{t('draw.layers.empty')}</p>
      ) : (
        <ul role="tree" aria-label={t('draw.layers.label')} aria-multiselectable="true" className="min-h-0 flex-1 overflow-y-auto pb-2">
          {visible.map(row => {
            const { node } = row
            const kids = isContainer(node) && node.children.length > 0
            const open = expanded.has(node.id)
            const selected = selection.includes(node.id)
            return (
              <li
                key={node.id}
                ref={el => { if (el) items.current.set(node.id, el); else items.current.delete(node.id) }}
                role="treeitem"
                aria-level={row.depth}
                aria-setsize={row.siblings}
                aria-posinset={row.position}
                aria-selected={selected}
                aria-expanded={kids ? open : undefined}
                aria-label={describeLayer(t, doc, node)}
                tabIndex={node.id === active ? 0 : -1}
                onKeyDown={e => onKeyDown(e, row)}
                onPointerDown={e => startDrag(e, row)}
                onClick={e => {
                  // The click that ends a drag isn't a selection
                  if (dragged.current) return
                  if (e.shiftKey || e.metaKey || e.ctrlKey) select(selected ? selection.filter(id => id !== node.id) : [...selection, node.id])
                  else select([node.id])
                }}
                onDoubleClick={() => setRenaming(node.id)}
                className={cn(
                  'group relative mx-1.5 flex h-7 cursor-default items-center gap-1 rounded-md pr-1 text-label outline-none',
                  drop?.rowId === node.id && drop.where === 'inside' && 'ring-2 ring-inset ring-focus',
                  'focus-visible:ring-2 focus-visible:ring-focus',
                  selected ? 'bg-fill-selected text-foreground' : 'text-secondary hover:bg-fill-hover',
                  !node.visible && 'text-tertiary',
                )}
                style={{ paddingLeft: 4 + (row.depth - 1) * 14 }}
              >
                {drop?.rowId === node.id && drop.where !== 'inside' && (
                  // Where the layers will land: a line above or below this row, at its depth
                  <span aria-hidden="true" className={cn('pointer-events-none absolute right-1 h-0.5 rounded-full bg-[var(--focus-ring)]', drop.where === 'above' ? '-top-px' : '-bottom-px')}
                    style={{ left: 4 + (row.depth - 1) * 14 }} />
                )}
                <span
                  aria-hidden="true"
                  onClick={e => { if (kids) { e.stopPropagation(); toggle(node.id) } }}
                  className="flex size-4 shrink-0 items-center justify-center text-tertiary"
                >
                  {kids && <Glyph name={open ? 'chevron-down' : 'chevron-right'} className="size-3" />}
                </span>
                <Glyph name={TYPE_GLYPH[node.type]} className="size-3.5 shrink-0 text-tertiary" />
                {renaming === node.id ? (
                  <InlineName
                    value={node.name}
                    label={t('draw.layers.renameField')}
                    onDone={name => {
                      setRenaming(null)
                      items.current.get(node.id)?.focus()
                      if (name && name !== node.name) commit([{ type: 'set', id: node.id, props: { name } }], t('draw.action.rename'))
                    }}
                  />
                ) : (
                  <span aria-hidden="true" className={cn('min-w-0 flex-1 truncate', !node.visible && 'line-through')}>{node.name}</span>
                )}
                {/* The row's name says hidden and locked in words; these buttons change them by pointer.
                    They stay out of the tab order (the tree has one stop); the keyboard uses Shift-Cmd-H and Shift-Cmd-L. */}
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={e => { e.stopPropagation(); setFlag(node, 'locked') }}
                  aria-label={node.locked ? t('draw.layers.unlockNamed', { name: node.name }) : t('draw.layers.lockNamed', { name: node.name })}
                  title={node.locked ? t('draw.layers.unlock') : t('draw.layers.lock')}
                  className={cn('flex size-6 shrink-0 items-center justify-center rounded-sm hover:bg-fill-pressed', node.locked ? 'text-secondary' : 'opacity-0 group-hover:opacity-100')}
                >
                  <Glyph name={node.locked ? 'lock' : 'unlock'} className="size-3.5" />
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={e => { e.stopPropagation(); setFlag(node, 'visible') }}
                  aria-label={node.visible ? t('draw.layers.hideNamed', { name: node.name }) : t('draw.layers.showNamed', { name: node.name })}
                  title={node.visible ? t('draw.layers.hide') : t('draw.layers.show')}
                  className={cn('flex size-6 shrink-0 items-center justify-center rounded-sm hover:bg-fill-pressed', node.visible ? 'opacity-0 group-hover:opacity-100' : 'text-secondary')}
                >
                  <Glyph name={node.visible ? 'eye' : 'eye-off'} className="size-3.5" />
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
