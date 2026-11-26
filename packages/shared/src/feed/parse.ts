/**
 * Feed parsing: RSS 2.0, RSS 1.0 (RDF), Atom and JSON Feed, by element name so namespaces
 * don't matter. Old blogs' feeds are often not quite XML (HTML entities like `&nbsp;`, bare
 * ampersands, control characters), so a feed the parser stops on is cleaned up and read again,
 * as Lookout does (FeedReader.swift), and the better of the two results is kept.
 */

import { XMLParser } from 'fast-xml-parser'

export interface ParsedFeed {
  title: string
  entries: Array<{ title: string; link: string; published?: string; summary: string }>
}

/** HTML's named entities that feeds use most, as the characters they stand for */
const ENTITIES: Record<string, string> = {
  nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
  copy: '©', reg: '®', trade: '™', bull: '•', middot: '·', laquo: '«', raquo: '»', times: '×', deg: '°',
  euro: '€', pound: '£', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  eacute: 'é', egrave: 'è', ecirc: 'ê', aacute: 'á', agrave: 'à', acirc: 'â', iacute: 'í', oacute: 'ó', ocirc: 'ô',
  uacute: 'ú', ntilde: 'ñ', ccedil: 'ç', auml: 'ä', ouml: 'ö', uuml: 'ü', szlig: 'ß', Eacute: 'É', Auml: 'Ä',
  Ouml: 'Ö', Uuml: 'Ü', aring: 'å', oslash: 'ø', aelig: 'æ', iexcl: '¡', iquest: '¿', shy: '\u00ad',
}

/** Plain text from HTML, whitespace collapsed, cut at `limit` characters */
export function plainText(html: string, limit: number): string {
  const text = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/p>|<\/li>|<\/h\d>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name] ?? m)
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length <= limit) return text
  const cut = text.slice(0, limit)
  const space = cut.lastIndexOf(' ')
  return `${(space > limit * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`
}

/** An ISO date from RFC 822, ISO 8601 or anything Date can read; undefined when it can't */
export function parseDate(text: string | undefined): string | undefined {
  if (!text) return undefined
  const ms = Date.parse(text.trim())
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString()
}

/** The feed as text XML can read: entities as characters, bare ampersands escaped */
export function sanitize(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&([A-Za-z][A-Za-z0-9]*);/g, (m, name: string) => {
      if (['amp', 'lt', 'gt', 'quot', 'apos'].includes(name)) return m
      const ch = ENTITIES[name]
      return ch ? `&#${ch.codePointAt(0)};` : `&amp;${name};`
    })
    .replace(/&(?!(?:[A-Za-z][A-Za-z0-9]*|#[0-9]+|#x[0-9A-Fa-f]+);)/g, '&amp;')
}

function textOf(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  if (Array.isArray(value)) return textOf(value[0])
  if (typeof value === 'object') {
    const v = value as Record<string, unknown>
    if ('#text' in v) return textOf(v['#text'])
    if ('__cdata' in v) return textOf(v.__cdata)
  }
  return ''
}

function asArray<T>(value: T | T[] | undefined): T[] {
  return value === undefined ? [] : Array.isArray(value) ? value : [value]
}

/** An Atom entry's link: rel="alternate" (or no rel) with an href */
function atomLink(link: unknown): string {
  for (const l of asArray(link as Record<string, unknown> | Array<Record<string, unknown>>)) {
    if (typeof l === 'string') return l
    const rel = (l['@_rel'] as string | undefined) ?? 'alternate'
    if (rel === 'alternate' && typeof l['@_href'] === 'string') return l['@_href'] as string
  }
  return ''
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  cdataPropName: '__cdata',
  processEntities: true,
  htmlEntities: true,
  parseTagValue: false,
  trimValues: true,
})

function fromXml(text: string): ParsedFeed | null {
  let doc: Record<string, unknown>
  try {
    doc = parser.parse(text) as Record<string, unknown>
  } catch {
    return null
  }
  const rss = doc.rss as Record<string, unknown> | undefined
  const rdf = doc.RDF as Record<string, unknown> | undefined
  const atom = doc.feed as Record<string, unknown> | undefined
  if (rss || rdf) {
    const channel = ((rss?.channel ?? rdf?.channel) ?? {}) as Record<string, unknown>
    const items = asArray((rss ? channel.item : rdf?.item) as Array<Record<string, unknown>> | undefined)
    return {
      title: plainText(textOf(channel.title), 200),
      entries: items.flatMap(item => {
        const link = textOf(item.link) || (typeof item.guid === 'object' ? textOf(item.guid) : textOf(item.guid))
        if (!/^https?:/.test(link)) return []
        const body = textOf(item.description) || textOf(item.encoded) || textOf(item.summary)
        const published = parseDate(textOf(item.pubDate) || textOf(item.date) || textOf(item.published) || textOf(item.updated))
        return [{
          title: plainText(textOf(item.title) || link, 300),
          link,
          ...(published ? { published } : {}),
          summary: plainText(body, 600),
        }]
      }),
    }
  }
  if (atom) {
    return {
      title: plainText(textOf(atom.title), 200),
      entries: asArray(atom.entry as Array<Record<string, unknown>> | undefined).flatMap(entry => {
        const link = atomLink(entry.link)
        if (!/^https?:/.test(link)) return []
        const published = parseDate(textOf(entry.published) || textOf(entry.updated))
        return [{
          title: plainText(textOf(entry.title) || link, 300),
          link,
          ...(published ? { published } : {}),
          summary: plainText(textOf(entry.summary) || textOf(entry.content), 600),
        }]
      }),
    }
  }
  return null
}

/** JSON Feed 1.x: {"version", "title", "items": [{"url", "title", "content_html", "date_published"}]} */
function fromJson(text: string): ParsedFeed | null {
  if (!text.trimStart().startsWith('{')) return null
  let json: Record<string, unknown>
  try {
    json = JSON.parse(text) as Record<string, unknown>
  } catch {
    return null
  }
  if (typeof json.version !== 'string' || !json.version.includes('jsonfeed.org') || !Array.isArray(json.items)) return null
  return {
    title: typeof json.title === 'string' ? json.title : '',
    entries: (json.items as Array<Record<string, unknown>>).flatMap(item => {
      const link = [item.url, item.external_url, item.id].find(v => typeof v === 'string' && /^https?:/.test(v)) as string | undefined
      if (!link) return []
      const body = [item.summary, item.content_html, item.content_text].find(v => typeof v === 'string') as string | undefined ?? ''
      const published = parseDate((item.date_published ?? item.date_modified) as string | undefined)
      return [{
        title: plainText((typeof item.title === 'string' && item.title) || body || link, 300),
        link,
        ...(published ? { published } : {}),
        summary: plainText(body, 600),
      }]
    }),
  }
}

/** A feed's title and entries; null when the text isn't a feed at all */
export function parseFeed(text: string): ParsedFeed | null {
  const json = fromJson(text)
  if (json) return json
  const first = fromXml(text)
  if (first && first.entries.length) return first
  const second = fromXml(sanitize(text))
  if (!first) return second
  if (!second) return first
  return second.entries.length > first.entries.length ? second : first
}
