/**
 * A layer in words, for the live region and the layers tree: its name, kind, size and place on the
 * page, and anything about it that you'd otherwise only see (hidden, locked, turned).
 */

import type { TFunction } from 'i18next'
import { worldBounds, type Drawing, type DrawNode } from '@craft-agent/draw'

const r = (n: number) => Math.round(n)

export function describeLayer(t: TFunction, doc: Drawing, node: DrawNode): string {
  const b = worldBounds(doc, node.id)
  const parts = [
    t('draw.describe.base', { name: node.name, kind: t(`draw.type.${node.type}`), width: r(node.width), height: r(node.height), x: r(b.x), y: r(b.y) }),
  ]
  if (node.rotation) parts.push(t('draw.describe.rotated', { degrees: r(node.rotation) }))
  if (!node.visible) parts.push(t('draw.describe.hidden'))
  if (node.locked) parts.push(t('draw.describe.locked'))
  return parts.join(', ')
}
