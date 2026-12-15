/**
 * Home: the welcome screen Smith opens on (renderer/components/home). Browser-safe: the settings
 * shape, its defaults, the Unsplash stand-in list and the picture-picking rule. The settings live in
 * config.json under `home` (config/smith-home.ts reads and writes them on the server).
 */

/** Where Home's background picture comes from. */
export type HomeBackgroundSource = 'folder' | 'unsplash' | 'none'

/** When Home changes to another picture. */
export type HomeBackgroundChange = 'open' | 'daily' | 'manual'

export interface HomeBackgroundSettings {
  source: HomeBackgroundSource
  /** Absolute path of the folder of pictures (source 'folder'). */
  folder: string | null
  change: HomeBackgroundChange
  /** How much to darken the picture behind the content, 0–80 (percent). */
  dim: number
}

export interface HomeSettings {
  /** Open Home when Smith starts instead of the last chat. */
  openOnLaunch: boolean
  /** Ask one question a day about a real moment from recent chats (learning/types.ts). */
  dailyQuestion: boolean
  /** Take Smith's accent colour from the picture showing (home/picture-accent.ts). */
  accentFromPicture: boolean
  background: HomeBackgroundSettings
}

/** What config.json holds: any part may be missing. */
export interface StoredHomeSettings {
  openOnLaunch?: boolean
  dailyQuestion?: boolean
  accentFromPicture?: boolean
  background?: Partial<HomeBackgroundSettings>
  /** The picture showing now, so 'daily' and 'manual' keep it. Maintained by the server. */
  current?: { key: string; pickedOn: string }
}

export const HOME_DIM_MIN = 0
export const HOME_DIM_MAX = 80

export const HOME_DEFAULTS: HomeSettings = {
  openOnLaunch: true,
  dailyQuestion: true,
  accentFromPicture: true,
  background: { source: 'unsplash', folder: null, change: 'open', dim: 35 },
}

/** Picture types Home shows from a folder. HEIC is turned into JPEG on the way. */
export const HOME_IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'avif', 'gif', 'heic', 'heif'] as const

export function isHomeImageName(name: string): boolean {
  if (name.startsWith('.')) return false
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  return (HOME_IMAGE_EXTENSIONS as readonly string[]).includes(ext)
}

/**
 * Unsplash stand-ins: landscape photos shown until a folder is chosen. Only their ids live here;
 * the picture itself loads straight from images.unsplash.com, and only while Unsplash is the source.
 */
export const UNSPLASH_PHOTOS = [
  '1506905925346-21bda4d32df4',
  '1469474968028-56623f02e42e',
  '1447752875215-b2761acb3c5d',
  '1501854140801-50d01698950b',
  '1470770841072-f978cf4d019e',
  '1464822759023-fed622ff2c3b',
  '1441974231531-c6227db76b6e',
  '1472214103451-9374bd1c798e',
  '1433086966358-54859d0ed716',
  '1500534314209-a25ddb2bd429',
] as const

export function unsplashPhotoUrl(id: string, width = 2400): string {
  return `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${width}&q=75`
}

/** Settings with every gap filled and every value kept in range. */
export function normalizeHomeSettings(stored: StoredHomeSettings | null | undefined): HomeSettings {
  const bg = stored?.background ?? {}
  const source: HomeBackgroundSource =
    bg.source === 'folder' || bg.source === 'unsplash' || bg.source === 'none' ? bg.source : HOME_DEFAULTS.background.source
  const change: HomeBackgroundChange =
    bg.change === 'open' || bg.change === 'daily' || bg.change === 'manual' ? bg.change : HOME_DEFAULTS.background.change
  const dimRaw = typeof bg.dim === 'number' && Number.isFinite(bg.dim) ? Math.round(bg.dim) : HOME_DEFAULTS.background.dim
  return {
    openOnLaunch: typeof stored?.openOnLaunch === 'boolean' ? stored.openOnLaunch : HOME_DEFAULTS.openOnLaunch,
    dailyQuestion: typeof stored?.dailyQuestion === 'boolean' ? stored.dailyQuestion : HOME_DEFAULTS.dailyQuestion,
    accentFromPicture: typeof stored?.accentFromPicture === 'boolean' ? stored.accentFromPicture : HOME_DEFAULTS.accentFromPicture,
    background: {
      source,
      folder: typeof bg.folder === 'string' && bg.folder.trim() ? bg.folder : null,
      change,
      dim: Math.min(HOME_DIM_MAX, Math.max(HOME_DIM_MIN, dimRaw)),
    },
  }
}

/**
 * Which picture to show, by key (a file name, or an Unsplash id).
 *
 * - 'open': a different one each time (never the one showing, when there's a choice)
 * - 'daily': the same one all day; a new one the first time Home opens on a new day
 * - 'manual': keep the one showing until asked for another
 * `next` (the "Show another" button) always moves on. A current key that's gone is replaced.
 */
export function pickHomePicture(
  keys: readonly string[],
  /** `stay`: keep the picture showing whatever the change setting (Tasks shows Home's picture without moving it on) */
  opts: { change: HomeBackgroundChange; current?: { key: string; pickedOn: string } | null; today: string; next?: boolean; stay?: boolean; random?: () => number },
): string | null {
  if (keys.length === 0) return null
  const random = opts.random ?? Math.random
  const current = opts.current && keys.includes(opts.current.key) ? opts.current : null
  const keep =
    !opts.next &&
    current !== null &&
    (opts.stay === true || opts.change === 'manual' || (opts.change === 'daily' && current.pickedOn === opts.today))
  if (keep) return current.key
  const pool = current && keys.length > 1 ? keys.filter((k) => k !== current.key) : keys
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))] ?? null
}

/** What the server hands Home to show. */
export type HomeBackground =
  | { source: 'none' }
  | { source: 'unsplash'; photoId: string }
  | { source: 'folder'; dataUrl: string; name: string; count: number }
  | { source: 'folder'; problem: 'no-folder' | 'missing' | 'empty' | 'unreadable' }

/** Settings › Home's view of the folder. */
export interface HomeFolderSummary {
  folder: string
  count: number
  /** Small previews of the first few pictures. */
  previews: { name: string; dataUrl: string }[]
  problem?: 'missing' | 'empty' | 'unreadable'
}
