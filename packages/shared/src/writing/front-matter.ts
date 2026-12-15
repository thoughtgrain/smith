/**
 * Front matter for drafts in the Writing view: a `---` block at the very top, read as simple `key: value` lines.
 *
 * The Writing view adds one key, `id`, the first time a draft gets something that lives in the sidecar
 * (comments, proposals, authorship), so the sidecar follows the file through renames and moves.
 * Everything else in the block is left exactly as it was. Browser-safe, no dependencies.
 */

export interface FrontMatter {
  /** Simple `key: value` pairs; values are trimmed and unquoted */
  data: Record<string, string>
  /** The text after the block (the whole text when there is no block) */
  body: string
  /** Characters the block takes at the start, including its closing line break */
  length: number
}

const BLOCK = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/

export function parseFrontMatter(text: string): FrontMatter {
  const match = BLOCK.exec(text)
  if (!match) return { data: {}, body: text, length: 0 }
  const data: Record<string, string> = {}
  for (const line of (match[1] ?? '').split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+):[ \t]*(.*)$/.exec(line)
    if (!kv || kv[1] === undefined) continue
    data[kv[1]] = (kv[2] ?? '').trim().replace(/^(['"])(.*)\1$/, '$2')
  }
  return { data, body: text.slice(match[0].length), length: match[0].length }
}

/**
 * Returns the draft's id, adding one to the front matter when it has none. `makeId` is injected
 * so callers choose the generator (crypto.randomUUID in Node) and tests stay deterministic.
 */
export function ensureFrontMatterId(text: string, makeId: () => string): { text: string; id: string; added: boolean } {
  const fm = parseFrontMatter(text)
  if (fm.data.id) return { text, id: fm.data.id, added: false }
  const id = makeId()
  if (fm.length === 0) {
    return { text: `---\nid: ${id}\n---\n${text}`, id, added: true }
  }
  // Insert as the block's first line, keeping every existing line as it was
  const eol = text.startsWith('---\r\n') ? '\r\n' : '\n'
  return { text: `---${eol}id: ${id}${eol}${text.slice(3 + eol.length)}`, id, added: true }
}

/**
 * Sets one `key: value` line in the front matter, adding the block when there is none. Every other
 * line stays exactly as it was. Values are single-line (line breaks become spaces).
 */
export function setFrontMatterValue(text: string, key: string, value: string): string {
  const clean = value.replace(/\s*\r?\n\s*/g, ' ').trim()
  const fm = parseFrontMatter(text)
  const eol = text.startsWith('---\r\n') ? '\r\n' : '\n'
  if (fm.length === 0) return `---\n${key}: ${clean}\n---\n${text}`
  const inner = text.slice(3 + eol.length, fm.length).replace(/\r?\n---[ \t]*(?:\r?\n)?$/, '')
  const lines = inner.split(/\r?\n/)
  const at = lines.findIndex(line => line.startsWith(`${key}:`))
  if (at >= 0) lines[at] = `${key}: ${clean}`
  else lines.push(`${key}: ${clean}`)
  return `---${eol}${lines.join(eol)}${eol}---${eol}${fm.body}`
}
