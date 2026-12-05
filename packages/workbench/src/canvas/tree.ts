/**
 * The layer tree as the Layers panel and the canvas keyboard see it: a flat, ordered view of IR
 * nodes with parent, siblings and depth, plus the words a screen reader hears for each layer.
 * Pure, so the keyboard model is testable without a DOM.
 */

import type { IRNode } from '../ir/types'

export interface Layer {
  id: string
  node: IRNode
  parentId: string | null
  depth: number
  /** Position among its siblings, 1-based, and how many siblings there are */
  position: number
  siblings: number
  childIds: string[]
}

/** Text and expression children are shown inside their parent, not as layers */
export function isLayerNode(node: IRNode): boolean {
  return node.kind === 'element' || node.kind === 'component' || node.kind === 'fragment'
}

/**
 * A node's layers. JSX inside an expression (`items.map(i => <li/>)`) is lifted into the parent,
 * so a mapped list still shows its item.
 */
export function layerChildren(node: IRNode): IRNode[] {
  return node.children.flatMap(c => (isLayerNode(c) ? [c] : c.kind === 'expression' ? layerChildren(c) : []))
}

/** Every layer in document order */
export function flattenLayers(roots: readonly IRNode[]): Map<string, Layer> {
  const out = new Map<string, Layer>()
  const visit = (node: IRNode, parentId: string | null, depth: number, position: number, siblings: number) => {
    const kids = layerChildren(node)
    out.set(node.id, { id: node.id, node, parentId, depth, position, siblings, childIds: kids.map(k => k.id) })
    kids.forEach((k, i) => visit(k, node.id, depth + 1, i + 1, kids.length))
  }
  const top = roots.filter(isLayerNode)
  top.forEach((r, i) => visit(r, null, 1, i + 1, top.length))
  return out
}

/** The layers a tree shows, given which ones are expanded */
export function visibleLayers(layers: Map<string, Layer>, expanded: ReadonlySet<string>): Layer[] {
  const out: Layer[] = []
  const walk = (ids: string[]) => {
    for (const id of ids) {
      const layer = layers.get(id)
      if (!layer) continue
      out.push(layer)
      if (expanded.has(id)) walk(layer.childIds)
    }
  }
  walk([...layers.values()].filter(l => l.parentId === null).map(l => l.id))
  return out
}

/** Every ancestor of a layer, nearest first */
export function ancestors(layers: Map<string, Layer>, id: string): string[] {
  const out: string[] = []
  let current = layers.get(id)?.parentId ?? null
  while (current) {
    out.push(current)
    current = layers.get(current)?.parentId ?? null
  }
  return out
}

export function siblingOf(layers: Map<string, Layer>, id: string, step: 1 | -1): string | null {
  const layer = layers.get(id)
  if (!layer) return null
  const ids = layer.parentId
    ? layers.get(layer.parentId)?.childIds ?? []
    : [...layers.values()].filter(l => l.parentId === null).map(l => l.id)
  const i = ids.indexOf(id)
  return ids[i + step] ?? null
}

/** Short name for a layer: the tag, or the component's name */
export function layerName(node: IRNode): string {
  if (node.kind === 'fragment') return 'Fragment'
  return node.tag ?? node.kind
}

/** A one-line summary of a layer's own text, for the tree and announcements */
export function layerText(node: IRNode, max = 40): string {
  const text = node.children
    .filter(c => c.kind === 'text' && c.text)
    .map(c => c.text)
    .join(' ')
    .trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/** What a screen reader hears when a layer is selected, e.g. "p, Every field note…, 1 of 2, in div" */
export function describeLayer(layers: Map<string, Layer>, id: string): string {
  const layer = layers.get(id)
  if (!layer) return ''
  const parts = [layerName(layer.node)]
  const text = layerText(layer.node)
  if (text) parts.push(text)
  parts.push(`${layer.position} of ${layer.siblings}`)
  const parent = layer.parentId ? layers.get(layer.parentId) : null
  if (parent) parts.push(`in ${layerName(parent.node)}`)
  if (layer.childIds.length) parts.push(`${layer.childIds.length} ${layer.childIds.length === 1 ? 'child' : 'children'}`)
  return parts.join(', ')
}

/**
 * The words a layer shows, when they can be edited on the canvas: an element or component whose
 * only content is one piece of plain text (`<h1>Hello</h1>`). Returns the text node's id, which
 * `setText` targets, or null when the layer mixes text with other layers or computes its text.
 */
export function editableText(node: IRNode): { textId: string; text: string } | null {
  if (node.kind !== 'element' && node.kind !== 'component') return null
  const content = node.children.filter(c => !(c.kind === 'text' && !(c.text ?? '').trim()))
  if (content.length !== 1 || content[0]!.kind !== 'text') return null
  return { textId: content[0]!.id, text: (content[0]!.text ?? '').trim() }
}
