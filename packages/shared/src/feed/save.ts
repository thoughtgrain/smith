/**
 * Save to…, the pure part: what a new Writing draft or a knowledge note holds when it's made
 * from an article. The source goes in front matter (`source`, `feed`, `published`, `rating`),
 * and the body is the rating's why and a short attributed quote, never the whole article: drafts
 * can end up published, and the article is a link away.
 */

import type { FeedRow, ReadableArticle } from './types.ts'

/** A quote is cut to this many characters, at a sentence end where one falls */
export const QUOTE_CHARS = 280

/** A front matter value, quoted only when a plain one would read wrong (`key: value` lines) */
function yaml(value: string): string {
  const plain = !/[\n\r]|: | #|^[\s"'#&*!|>%@`{}[\],?-]|\s$/.test(value)
  return plain ? value : JSON.stringify(value)
}

/** A file name from a title: lower case, dashes, at most 60 characters */
export function slugFromTitle(title: string): string {
  const slug = title.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '')
  return slug || 'from-feed'
}

/** The first sentence or two worth quoting: the article's first paragraph, else the summary */
export function pickQuote(row: Pick<FeedRow, 'summary'>, article?: ReadableArticle | null): string {
  const first = article?.blocks.find(b => b.type === 'paragraph' && b.text.split(/\s+/).length >= 8)
  const text = (first && first.type === 'paragraph' ? first.text : row.summary).trim()
  if (text.length <= QUOTE_CHARS) return text
  const cut = text.slice(0, QUOTE_CHARS)
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '))
  return end > 80 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' ')).trimEnd()}…`
}

function ratingLine(row: FeedRow, patternWords?: string): string | null {
  if (!row.rating) return null
  const who = row.rating.by === 'device' ? ' (on device)' : ' (Scout)'
  const what = row.rating.rating === 'pattern' || row.rating.pattern ? `Pattern: ${patternWords ?? row.rating.pattern}` : row.rating.rating === 'signal' ? 'Signal' : 'Hype'
  return `${what}${who}${row.rating.why ? `. ${row.rating.why}` : ''}`
}

/** The whole Markdown of a new draft (or knowledge note) from a row */
export function draftFromRow(row: FeedRow, article?: ReadableArticle | null, patternWords?: string): string {
  const author = article?.byline
  const fields = [
    `source: ${yaml(row.link)}`,
    `feed: ${yaml(row.source)}`,
    ...(row.published ? [`published: ${row.published.slice(0, 10)}`] : []),
    ...(row.rating ? [`rating: ${row.rating.pattern ? 'pattern' : row.rating.rating}`] : []),
  ]
  const quote = pickQuote(row, article)
  const attribution = `${author ? `${author}, ` : ''}[${row.source.replace(/[[\]]/g, '')}](${row.link})`
  const rating = ratingLine(row, patternWords)
  return [
    '---',
    ...fields,
    '---',
    `# ${row.title}`,
    '',
    ...(quote ? [...quote.split('\n').map(l => `> ${l}`), `> ${attribution}`, ''] : [`From ${attribution}`, '']),
    ...(rating ? [rating, ''] : []),
    '',
  ].join('\n')
}
