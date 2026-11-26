/**
 * The feeds I follow, in `~/.config/lookout/feeds.opml`: the file Lookout's Reader keeps, and
 * the format every feed reader imports and exports, so the list moves between Lookout, Craft,
 * NetNewsWire and Reeder untouched. Every <outline> with an xmlUrl counts, at any depth
 * (readers nest feeds in folders); duplicates keep the first.
 */

import { homedir } from 'node:os'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { XMLParser } from 'fast-xml-parser'
import type { Subscription } from './types.ts'

export function defaultOpmlPath(): string {
  return join(homedir(), '.config', 'lookout', 'feeds.opml')
}

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', processEntities: true, htmlEntities: true })

export function parseOpml(text: string): Subscription[] {
  let doc: Record<string, unknown>
  try {
    doc = parser.parse(text) as Record<string, unknown>
  } catch {
    return []
  }
  const found: Subscription[] = []
  const seen = new Set<string>()
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk)
    if (!node || typeof node !== 'object') return
    const o = node as Record<string, unknown>
    const url = (o.xmlUrl ?? o.xmlurl) as string | undefined
    if (typeof url === 'string' && url && !seen.has(url)) {
      seen.add(url)
      let host = url
      try { host = new URL(url).host } catch { /* keep the address */ }
      const title = (o.title ?? o.text ?? host) as string
      const site = (o.htmlUrl ?? o.htmlurl) as string | undefined
      found.push({ url, title: String(title), ...(site ? { siteUrl: String(site) } : {}) })
    }
    if (o.outline) walk(o.outline)
  }
  const body = (doc.opml as Record<string, unknown> | undefined)?.body as Record<string, unknown> | undefined
  if (body) walk(body.outline)
  return found
}

export async function readSubscriptions(path = defaultOpmlPath()): Promise<Subscription[]> {
  try {
    return parseOpml(await readFile(path, 'utf8'))
  } catch {
    return []
  }
}
