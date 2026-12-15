/**
 * The accent colour taken from the Home picture (browser-safe, pure).
 *
 * The renderer draws the picture small and hands its pixels here. I group the colourful pixels
 * by hue, pick the hue the picture has the most of (weighted by how colourful each pixel is),
 * and keep that hue and a tamed version of its strength. Lightness is not taken from the
 * picture: it's fixed per mode, and the theme's contrast solver (config/theme-roles.ts) then
 * works out every accent role from it, so text on and in the accent stays at 4.5:1 and the
 * focus ring and fills at 3:1 or better whatever the picture is.
 *
 * Returns null for a picture with too little colour (snow, fog, black and white); the theme's
 * own accent stays then.
 */

export interface PictureAccent {
  /** oklch() strings, ready to use as a theme's accent in light and dark */
  light: string
  dark: string
  /** The hue picked, in degrees (for tests and debugging) */
  hue: number
}

/** Hue buckets around the circle */
const BUCKETS = 36
/** Below this OKLab chroma a pixel counts as grey */
const MIN_CHROMA = 0.035
/** Share of pixels that must be colourful before the picture gets a say */
const MIN_COLOURFUL_SHARE = 0.04
/**
 * Hues that would read as an error colour on a button (reds, ~350°–40°): a picture there
 * gets its next most common hue instead, or none.
 */
const AVOID = (h: number) => h >= 350 || h < 40

const LIGHT_L = 0.52
const DARK_L = 0.72
const MIN_C = 0.09
const MAX_C = 0.15

function linear(v: number): number {
  const c = v / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** sRGB (0–255) to OKLab [L, a, b] */
export function rgbToOklab(r: number, g: number, b: number): [number, number, number] {
  const lr = linear(r), lg = linear(g), lb = linear(b)
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

/**
 * @param rgba - pixels as from canvas getImageData (4 bytes each); a few thousand is plenty
 */
export function accentFromPixels(rgba: ArrayLike<number>): PictureAccent | null {
  const weight = new Float64Array(BUCKETS)
  const sumA = new Float64Array(BUCKETS)
  const sumB = new Float64Array(BUCKETS)
  const sumC = new Float64Array(BUCKETS)
  let total = 0
  let colourful = 0
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3]! < 128) continue
    total++
    const [L, a, b] = rgbToOklab(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!)
    const c = Math.hypot(a, b)
    // Near-black and near-white pixels carry little real colour
    if (c < MIN_CHROMA || L < 0.18 || L > 0.96) continue
    colourful++
    const hue = (Math.atan2(b, a) * 180 / Math.PI + 360) % 360
    const k = Math.floor(hue / (360 / BUCKETS)) % BUCKETS
    // Colourful pixels count more, but a few vivid ones shouldn't beat a whole sky
    const w = Math.min(c, 0.2)
    weight[k] = weight[k]! + w
    sumA[k] = sumA[k]! + a * w
    sumB[k] = sumB[k]! + b * w
    sumC[k] = sumC[k]! + c * w
  }
  if (total === 0 || colourful / total < MIN_COLOURFUL_SHARE) return null

  // Score each bucket with its neighbours so a hue split across a boundary isn't penalised
  const order = [...Array(BUCKETS).keys()]
    .map(k => {
      const prev = (k + BUCKETS - 1) % BUCKETS
      const next = (k + 1) % BUCKETS
      return { k, score: weight[k]! + 0.5 * (weight[prev]! + weight[next]!) }
    })
    .sort((x, y) => y.score - x.score)

  for (const { k } of order) {
    if (weight[k]! === 0) continue
    const hue = (Math.atan2(sumB[k]!, sumA[k]!) * 180 / Math.PI + 360) % 360
    if (AVOID(hue)) continue
    const chroma = Math.min(MAX_C, Math.max(MIN_C, sumC[k]! / weight[k]!))
    const h = Math.round(hue)
    const c = chroma.toFixed(3)
    return { hue: h, light: `oklch(${LIGHT_L} ${c} ${h})`, dark: `oklch(${DARK_L} ${c} ${h})` }
  }
  return null
}
