/**
 * Things a turn made in Smith's apps: a drawing (draw_create), a page (create_page) or a draft
 * (writing_create). The turn shows each as a card under the answer, so what a chat creates is one
 * click from the app it lives in, the way Claude shows artifacts.
 *
 * Read from the turn's own finished tool calls, so it needs no extra state and works for old turns
 * too. Session tools arrive as `mcp__session__<name>` from the Claude backend and bare from others.
 */

import type { ActivityItem } from '../TurnCard'

export type TurnAssetKind = 'drawing' | 'page' | 'draft'

export interface TurnAsset {
  kind: TurnAssetKind
  /** Drawing or page slug, or the draft's library-relative path */
  id: string
  name: string
}

/** `mcp__session__draw_create` → `draw_create`; bare names pass through */
export function bareToolName(toolName: string): string {
  const at = toolName.lastIndexOf('__')
  return at >= 0 ? toolName.slice(at + 2) : toolName
}

function parseJson(text: string | undefined): Record<string, unknown> | null {
  if (!text) return null
  try {
    const value: unknown = JSON.parse(text)
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
  } catch {
    return null
  }
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

function assetOf(activity: ActivityItem): TurnAsset | null {
  if (activity.status !== 'completed' || !activity.toolName) return null
  const input = activity.toolInput ?? {}
  switch (bareToolName(activity.toolName)) {
    case 'draw_create': {
      const out = parseJson(activity.content)
      const slug = str(out?.slug)
      return slug ? { kind: 'drawing', id: slug, name: str(out?.name) ?? str(input.name) ?? slug } : null
    }
    case 'create_page': {
      const out = parseJson(activity.content)
      const slug = str(out?.slug)
      return slug ? { kind: 'page', id: slug, name: str(out?.name) ?? str(input.name) ?? slug } : null
    }
    case 'writing_create': {
      // "Created <path>\nhash: <hash>"
      const path = /^Created (.+)$/m.exec(activity.content ?? '')?.[1]?.trim()
      if (!path) return null
      const fallback = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '')
      return { kind: 'draft', id: path, name: str(input.title) ?? fallback }
    }
    default:
      return null
  }
}

/** What the turn created, in the order it was made, each once */
export function assetsFromActivities(activities: readonly ActivityItem[]): TurnAsset[] {
  const seen = new Set<string>()
  const out: TurnAsset[] = []
  for (const activity of activities) {
    const asset = assetOf(activity)
    if (!asset) continue
    const key = `${asset.kind}:${asset.id}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(asset)
  }
  return out
}
