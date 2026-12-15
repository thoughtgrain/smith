/**
 * The accent colour taken from the Home picture, for the whole window.
 *
 * Home samples its picture (samplePictureAccent) and sets the result here; ThemeContext layers it
 * over the theme as the accent, and the contrast solver works out every accent role from it. The
 * window keeps a copy in localStorage so the colour is there from the first paint, before Home
 * has loaded its picture again. config.json's `home.accentFromPicture` stays the switch.
 */
/* eslint-disable smith/no-localstorage */

import { accentFromPixels, type PictureAccent } from '@smith/shared/home/picture-accent'

const KEY = 'smith.home.pictureAccent'
/** Pixels across the sample; 48×48 is plenty to find the main hue */
const SAMPLE = 48

let current: PictureAccent | null = read()
const listeners = new Set<() => void>()

function read(): PictureAccent | null {
  try {
    const raw = window.localStorage.getItem(KEY)
    if (!raw) return null
    const v = JSON.parse(raw) as PictureAccent
    return typeof v?.light === 'string' && typeof v?.dark === 'string' && typeof v?.hue === 'number' ? v : null
  } catch {
    return null
  }
}

export function getPictureAccent(): PictureAccent | null {
  return current
}

export function subscribePictureAccent(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function setPictureAccent(next: PictureAccent | null): void {
  if (next?.light === current?.light && next?.dark === current?.dark) return
  current = next
  try {
    if (next) window.localStorage.setItem(KEY, JSON.stringify(next))
    else window.localStorage.removeItem(KEY)
  } catch {
    // storage unavailable: the colour still applies for this window
  }
  for (const l of listeners) l()
}

/**
 * Reads a picture's pixels and picks its accent. Null when the picture can't be read (a host that
 * doesn't allow it, a broken file) or has too little colour; the caller keeps the theme's accent.
 */
export async function samplePictureAccent(url: string): Promise<PictureAccent | null> {
  try {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.src = url
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = SAMPLE
    canvas.height = SAMPLE
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, SAMPLE, SAMPLE)
    return accentFromPixels(ctx.getImageData(0, 0, SAMPLE, SAMPLE).data)
  } catch {
    return null
  }
}
