/**
 * Fuzzy matching for launcher results, tuned for how people type into launchers: the start of a
 * name, the starts of its words ("vs" for VoiceStudio), or a run of letters in order ("flca" for
 * Felucca), in that order of preference. Ported from Lookout's Matcher.
 */

/** Lowercased with accents folded, so "café" matches "cafe" */
export function normalize(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim()
}

/** Words split at spaces, punctuation and lowerCamel humps: "VoiceStudio" → voice, studio */
export function wordStarts(text: string): string[] {
  const words: string[] = []
  let current = ''
  let previous = ''
  for (const c of text) {
    const boundary = !/[\p{L}\p{N}]/u.test(c)
    const hump = /\p{Lu}/u.test(c) && /\p{Ll}/u.test(previous)
    if (boundary) {
      if (current) words.push(current)
      current = ''
    } else {
      if (hump && current) {
        words.push(current)
        current = ''
      }
      current += c
    }
    previous = c
  }
  if (current) words.push(current)
  return words.map(normalize).filter(Boolean)
}

/** Letters of q appear in c in order; how many characters were skipped, or null */
export function subsequenceGaps(q: string, c: string): number | null {
  let gaps = 0
  let index = 0
  for (const ch of q) {
    const found = c.indexOf(ch, index)
    if (found === -1) return null
    gaps += found - index
    index = found + 1
  }
  return gaps
}

/** Prefers shorter names among equal matches: "Notes" before "Notes Exporter" */
function lengthPenalty(c: string, q: string): number {
  return Math.min(10, Math.max(0, c.length - q.length) * 0.25)
}

/** A score from 0 up (higher is better), or null when the query doesn't match */
export function matchScore(query: string, candidate: string): number | null {
  const q = normalize(query)
  if (!q) return 0
  const c = normalize(candidate)
  if (!c) return null
  if (c === q) return 100
  if (c.startsWith(q)) return 90 - lengthPenalty(c, q)
  const words = wordStarts(candidate)
  const initials = words.map(w => w[0]).join('')
  if (q.length > 1 && initials.startsWith(q)) return 80 - lengthPenalty(initials, q)
  if (words.some(w => w.startsWith(q))) return 70 - lengthPenalty(c, q)
  if (c.includes(q)) return 55 - lengthPenalty(c, q)
  const gaps = subsequenceGaps(q, c)
  if (gaps !== null) return Math.max(10, 40 - gaps * 2 - lengthPenalty(c, q))
  return null
}
