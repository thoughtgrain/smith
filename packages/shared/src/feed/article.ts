/**
 * An article reduced to what's worth reading: headings, paragraphs, quotes, list items, code
 * and images, without the site's navigation, ads, forms and scripts. No browser and no scripts
 * run: the page is fetched on this machine and read as HTML, which is quick, private and enough
 * for articles. A page built entirely by scripts comes back thin, and Feed says so and offers
 * the browser (the same rule as Lookout's ReadableArticle.swift).
 *
 * The container is the page's <article> (or <main>, or the element whose paragraphs hold the
 * most text), so a sidebar's links never read as the article.
 */

import { parse, type HTMLElement } from 'node-html-parser'
import { plainText } from './parse.ts'
import type { ArticleBlock, ReadableArticle } from './types.ts'

/** Under this many words it isn't the article */
export const THIN_WORDS = 120

const DROP = 'script, style, noscript, nav, header, footer, aside, form, button, iframe, svg, template, figure figcaption ~ *, [hidden], [aria-hidden="true"], .share, .social, .related, .newsletter, .comments, #comments'

function text(el: HTMLElement): string {
  return plainText(el.innerHTML, 20_000)
}

function words(s: string): number {
  return s.split(/\s+/).filter(Boolean).length
}

/** The element whose own paragraphs hold the most text */
function densest(root: HTMLElement): HTMLElement {
  let best = root
  let bestScore = 0
  for (const p of root.querySelectorAll('p')) {
    const parent = p.parentNode as HTMLElement | null
    if (!parent) continue
    const score = parent.childNodes
      .filter(n => (n as HTMLElement).tagName === 'P')
      .reduce((sum, n) => sum + words(text(n as HTMLElement)), 0)
    if (score > bestScore) {
      bestScore = score
      best = parent
    }
  }
  return best
}

function absolute(src: string, base: string): string | null {
  try {
    const url = new URL(src, base)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null
  } catch {
    return null
  }
}

export function readableArticle(html: string, url: string): ReadableArticle {
  const doc = parse(html, { blockTextElements: { script: false, style: false, noscript: false, pre: true } })
  const title =
    doc.querySelector('meta[property="og:title"]')?.getAttribute('content')?.trim() ||
    doc.querySelector('h1')?.text.trim() ||
    doc.querySelector('title')?.text.trim() ||
    url
  const byline =
    doc.querySelector('meta[name="author"]')?.getAttribute('content')?.trim() ||
    doc.querySelector('[rel="author"]')?.text.trim() ||
    undefined

  const container = doc.querySelector('article') ?? doc.querySelector('main') ?? doc.querySelector('[role="main"]') ?? densest(doc)
  for (const el of container.querySelectorAll(DROP)) el.remove()

  const blocks: ArticleBlock[] = []
  let firstHeading = true
  for (const el of container.querySelectorAll('h1, h2, h3, h4, h5, h6, p, blockquote, li, pre, img')) {
    const tag = el.tagName
    // Inner blocks of a quote or a list item are read with it
    if (tag !== 'IMG' && el.closest('blockquote') && tag !== 'BLOCKQUOTE') continue
    if (tag === 'P' && el.closest('li')) continue
    if (tag === 'IMG') {
      const src = absolute(el.getAttribute('src') ?? '', url)
      if (src) blocks.push({ type: 'image', src, alt: el.getAttribute('alt')?.trim() ?? '' })
      continue
    }
    if (tag === 'PRE') {
      const code = el.text.replace(/\s+$/, '')
      if (code) blocks.push({ type: 'code', text: code })
      continue
    }
    const t = text(el)
    if (!t) continue
    if (/^H\d$/.test(tag)) {
      // The page's own title heading repeats the title above the article
      if (firstHeading && t === title) { firstHeading = false; continue }
      firstHeading = false
      blocks.push({ type: 'heading', text: t, level: Number(tag[1]) })
    } else if (tag === 'BLOCKQUOTE') {
      blocks.push({ type: 'quote', text: t })
    } else if (tag === 'LI') {
      blocks.push({ type: 'listItem', text: t })
    } else {
      blocks.push({ type: 'paragraph', text: t })
    }
  }
  const wordCount = blocks.reduce((n, b) => n + (b.type === 'image' ? 0 : words(b.text)), 0)
  return { url, title, ...(byline ? { byline } : {}), blocks, wordCount, thin: wordCount < THIN_WORDS }
}

/** The article's words, for search and for the on-device model */
export function articleText(article: ReadableArticle): string {
  return [article.title, ...article.blocks.map(b => (b.type === 'image' ? b.alt : b.text))].filter(Boolean).join('\n')
}
