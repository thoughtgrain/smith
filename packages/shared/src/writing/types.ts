/**
 * The writing library: plain Markdown files in a folder I pick (default ~/Knowledge/Writing).
 *
 * Browser-safe types only; the Node implementation is library.ts. Paths are always relative to
 * the library root with `/` separators. The Writing view's own state lives in `.writing/` at the root (flags,
 * The writing log, later comments and proposals), never in the Markdown files.
 */

export interface WritingEntry {
  /** Library-relative path, e.g. `Essays/a lighter today.md` */
  path: string
  /** The first `# heading`, else the file name without `.md` */
  title: string
  /** The start of the first paragraph after the title, up to ~160 characters */
  excerpt: string
  words: number
  /** Folder part of the path ('' at the root) */
  folder: string
  modifiedAt: number
  createdAt: number
  starred: boolean
  pinned: boolean
  /** A daily note: `daily/YYYY-MM-DD.md` */
  day?: string
  /** The chat that made it, from its front matter's `session` line */
  sessionId?: string
}

export interface WritingLibrary {
  /** Absolute path of the library root on the machine that holds it */
  root: string
  entries: WritingEntry[]
  /** Every folder, library-relative, sorted; excludes hidden folders and `daily` */
  folders: string[]
  /** Words written per local day (yyyy-mm-dd), from saves */
  log: Record<string, number>
  /** The same per draft: day → library path → words added that day */
  fileLog: Record<string, Record<string, number>>
  /** True when the scan stopped at its file or depth cap */
  truncated: boolean
}

export interface WritingFile {
  path: string
  content: string
  /** sha256 of the content: the base for the next write */
  hash: string
  modifiedAt: number
}

export type WriteResult =
  | { ok: true; path: string; hash: string; modifiedAt: number }
  /** The file changed on disk since `baseHash`; nothing was written */
  | { ok: false; conflict: { content: string | null; hash: string | null } }

export interface WritingFlags {
  starred?: boolean
  pinned?: boolean
}

export interface WritingChangedEvent {
  /** Library-relative paths that changed, when known */
  paths?: string[]
}

/** The writing-model value for Apple's on-device model (Settings → Writing) */
export const ON_DEVICE_WRITING_MODEL = 'apple-on-device'

/** Why Apple's on-device model can or can't be used (server-core runtime/platform.ts) */
export type OnDeviceStatus = 'available' | 'deviceNotEligible' | 'appleIntelligenceNotEnabled' | 'modelNotReady' | 'unavailable' | 'unsupported'

/** the writing model setting: what was picked, and what's used (always on this machine) */
export interface WritingConnectionSetting {
  /** The picked connection slug, ON_DEVICE_WRITING_MODEL, or null for Automatic */
  picked: string | null
  /** What the Writing view uses now: the picked one if it's usable, else the on-device model, else the first local connection */
  effective: string | null
  /** Apple's on-device model on this Mac; null where the host has none (another platform, the web UI) */
  onDevice?: OnDeviceStatus | null
}

/** Today's daily prompt, as the card shows it */
export type DailyPromptResult = (
  | { state: 'ready'; text: string; day: string; model: string }
  /** "Hide for today" was picked */
  | { state: 'hidden'; day: string }
  /** No local (loopback) model is set up, so nothing was asked */
  | { state: 'noLocalModel'; day: string }
  /**
   * Still being written: a slow local model takes longer than one request may wait. The job keeps
   * running on the server, and asking again joins it (or reads the saved prompt once it's done).
   */
  | { state: 'pending'; day: string }
  | { state: 'error'; day: string; message: string }
) & {
  /** What prompts should be about (Customize), when set */
  instructions?: string
}

export const WRITING_DAILY_FOLDER = 'daily'
export const WRITING_STATE_FOLDER = '.writing'
