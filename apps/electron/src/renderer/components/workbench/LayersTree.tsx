/**
 * Layers: the accessible view of the canvas, following the ARIA tree pattern.
 *
 * One item is in the tab order at a time (roving tabindex), and focus follows selection, so moving
 * through the tree selects on the canvas. Up and Down move through visible items, Right opens a
 * layer or goes to its first child, Left closes it or goes to its parent, Home and End jump, and
 * typing a letter finds the next layer whose name starts with it.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight } from '@craft-agent/ui/glyphs'
import { ancestors, layerName, layerText, visibleLayers, type Layer } from '@craft-agent/workbench/canvas'
import { cn } from '@/lib/utils'

interface Props {
  layers: Map<string, Layer>
  selectedId: string | null
  onSelect: (id: string) => void
}

export function LayersTree({ layers, selectedId, onSelect }: Props) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = React.useState<Set<string>>(() => new Set([...layers.values()].filter(l => l.depth === 1).map(l => l.id)))
  const items = React.useRef(new Map<string, HTMLLIElement>())
  const focusOnSelect = React.useRef(false)

  // A layer selected on the canvas opens its ancestors, so it's always visible here
  React.useEffect(() => {
    if (!selectedId || !layers.has(selectedId)) return
    const up = ancestors(layers, selectedId)
    setExpanded(prev => (up.every(id => prev.has(id)) ? prev : new Set([...prev, ...up])))
  }, [selectedId, layers])

  const visible = React.useMemo(() => visibleLayers(layers, expanded), [layers, expanded])
  const active = selectedId && visible.some(l => l.id === selectedId) ? selectedId : visible[0]?.id ?? null

  React.useEffect(() => {
    if (focusOnSelect.current && active) {
      focusOnSelect.current = false
      items.current.get(active)?.focus()
    } else if (active) {
      items.current.get(active)?.scrollIntoView({ block: 'nearest' })
    }
  }, [active])

  function go(id: string | null | undefined) {
    if (!id) return
    focusOnSelect.current = true
    onSelect(id)
  }

  function toggle(id: string, open?: boolean) {
    setExpanded(prev => {
      const next = new Set(prev)
      const shouldOpen = open ?? !prev.has(id)
      if (shouldOpen) next.add(id)
      else next.delete(id)
      return next
    })
  }

  function onKeyDown(e: React.KeyboardEvent, layer: Layer) {
    const i = visible.findIndex(l => l.id === layer.id)
    const hasKids = layer.childIds.length > 0
    switch (e.key) {
      case 'ArrowDown': go(visible[i + 1]?.id); break
      case 'ArrowUp': go(visible[i - 1]?.id); break
      case 'Home': go(visible[0]?.id); break
      case 'End': go(visible[visible.length - 1]?.id); break
      case 'ArrowRight':
        if (!hasKids) return
        if (!expanded.has(layer.id)) toggle(layer.id, true)
        else go(layer.childIds[0])
        break
      case 'ArrowLeft':
        if (hasKids && expanded.has(layer.id)) toggle(layer.id, false)
        else go(layer.parentId)
        break
      case 'Enter':
      case ' ':
        if (hasKids) toggle(layer.id)
        break
      default: {
        if (e.key.length !== 1 || e.metaKey || e.ctrlKey || e.altKey) return
        const ch = e.key.toLowerCase()
        const order = [...visible.slice(i + 1), ...visible.slice(0, i + 1)]
        go(order.find(l => layerName(l.node).toLowerCase().startsWith(ch))?.id)
      }
    }
    e.preventDefault()
  }

  if (layers.size === 0) {
    return <p className="px-3 py-2 text-caption text-tertiary">{t('workbench.layers.empty')}</p>
  }

  return (
    <ul role="tree" aria-label={t('workbench.layers.label')} className="flex flex-col py-1">
      {visible.map(layer => {
        const hasKids = layer.childIds.length > 0
        const open = expanded.has(layer.id)
        const selected = layer.id === selectedId
        const text = layerText(layer.node, 28)
        return (
          <li
            key={layer.id}
            ref={el => { if (el) items.current.set(layer.id, el); else items.current.delete(layer.id) }}
            role="treeitem"
            aria-level={layer.depth}
            aria-setsize={layer.siblings}
            aria-posinset={layer.position}
            aria-selected={selected}
            aria-expanded={hasKids ? open : undefined}
            tabIndex={layer.id === active ? 0 : -1}
            onKeyDown={e => onKeyDown(e, layer)}
            onClick={() => onSelect(layer.id)}
            className={cn(
              'mx-1.5 flex h-7 cursor-default items-center gap-1 rounded-md pr-2 text-label outline-none',
              'focus-visible:ring-2 focus-visible:ring-focus',
              selected ? 'bg-fill-selected font-medium text-foreground' : 'text-secondary hover:bg-fill-hover',
            )}
            style={{ paddingLeft: 6 + (layer.depth - 1) * 14 }}
          >
            <span
              aria-hidden="true"
              onClick={e => { e.stopPropagation(); if (hasKids) toggle(layer.id) }}
              className={cn('inline-flex size-4 shrink-0 items-center justify-center text-tertiary', !hasKids && 'invisible')}
            >
              <ChevronRight className={cn('size-3 transition-transform', open && 'rotate-90')} />
            </span>
            <span className={cn('shrink-0 font-mono text-label-sm', layer.node.kind === 'component' && 'text-accent')}>{layerName(layer.node)}</span>
            {text && <span className="min-w-0 truncate text-label-sm text-tertiary">{text}</span>}
          </li>
        )
      })}
    </ul>
  )
}
