/**
 * Platform services — dependency injection seam.
 *
 * SessionManager and core handlers receive this instead of importing
 * directly from 'electron'. On Electron, the implementations wrap
 * app/shell/nativeImage. On headless Node, they use sharp/pino/etc.
 */

export interface Logger {
  info(...args: unknown[]): void
  warn(...args: unknown[]): void
  error(...args: unknown[]): void
  debug(...args: unknown[]): void
}

export interface ImageProcessor {
  /** Get image dimensions. Returns null if buffer is not a valid image. */
  getMetadata(buffer: Buffer): Promise<{ width: number; height: number } | null>

  /**
   * Process an image: resize and/or re-encode.
   * @param input - Buffer or file path
   * @param opts.resize - target dimensions (default: no resize)
   * @param opts.fit - 'inside' to maintain aspect ratio (default: 'inside')
   * @param opts.format - output format (default: 'png')
   * @param opts.quality - JPEG quality 0-100 (default: 90)
   */
  process(
    input: Buffer | string,
    opts?: {
      resize?: { width: number; height: number }
      fit?: 'inside' | 'cover' | 'fill'
      format?: 'png' | 'jpeg'
      quality?: number
    },
  ): Promise<Buffer>
}

/** Why the on-device model can or can't be used (on-device-model.swift's codes) */
export type OnDeviceAvailability =
  | 'available'
  | 'deviceNotEligible'
  | 'appleIntelligenceNotEnabled'
  | 'modelNotReady'
  | 'unavailable'
  | 'unsupported'

/**
 * Apple's on-device model (Foundation Models), provided by the Electron host on macOS 26+.
 * The writing handlers use it for the daily prompt, quick actions and the Margin.
 */
export type OnDeviceShape = 'text' | 'marginAction' | 'marginFinal' | 'feedRating' | 'feedQuery' | 'feedPattern'

export interface OnDeviceModel {
  /** Shown as the model's name (a tooltip on the writing helper's replies) */
  name: string
  availability(): OnDeviceAvailability
  /**
   * One turn in a fresh session; rejects with a short sentence on failure.
   * - `shape`: 'text' (default), or a Margin action as JSON through guided generation:
   *   'marginAction' (search, reply or propose) or 'marginFinal' (reply or propose); for Feed,
   *   'feedRating', 'feedQuery' and 'feedPattern' (packages/shared/src/feed/rating.ts).
   * - `signal`: aborting it cancels the request on the model and rejects with the signal's reason.
   */
  respond(prompt: string, options?: { instructions?: string; maxTokens?: number; shape?: OnDeviceShape; signal?: AbortSignal }): Promise<string>
}

/**
 * Apple Reminders through the Smith app's EventKit helper (Electron on macOS). Each call runs the
 * helper once; it rejects with a short sentence on failure. Shapes: `@smith/shared/todos/types`.
 */
export interface RemindersBridge {
  access(): Promise<import('@smith/shared/todos/types').RemindersAccess>
  /** Shows macOS's prompt the first time; returns the access after it's answered */
  requestAccess(): Promise<import('@smith/shared/todos/types').RemindersAccess>
  lists(): Promise<{ id: string; title: string; color?: string }[]>
  items(listIds: string[], opts: { includeCompleted: boolean; completedSinceMs?: number }): Promise<RemindersItem[]>
  add(input: { listId: string; title: string; notes?: string; due?: { date: string; time?: string } | null; priority?: number }): Promise<RemindersItem>
  update(input: { id: string; title?: string; notes?: string | null; due?: { date: string; time?: string } | null; completed?: boolean; priority?: number }): Promise<RemindersItem>
  remove(id: string): Promise<void>
}

export interface RemindersItem {
  id: string
  listId: string
  title: string
  notes?: string
  due?: { date: string; time?: string } | null
  completed: boolean
  completedAtMs?: number | null
  priority: number
  createdAtMs?: number | null
  modifiedAtMs?: number | null
}

export interface PlatformServices {
  // -- Path resolution --
  appRootPath: string
  resourcesPath: string
  isPackaged: boolean

  // -- App metadata --
  appVersion: string

  // -- Apple Reminders (Electron on macOS with the helper built; absent elsewhere) --
  reminders?: RemindersBridge

  // -- Image processing (nativeImage on Electron, sharp on headless) --
  imageProcessor: ImageProcessor

  // -- OS integration (no-ops on headless) --
  openPath?(path: string): Promise<void>
  openExternal?(url: string): Promise<void>
  showItemInFolder?(path: string): void

  // -- App lifecycle (no-ops on headless) --
  quit?(): void
  systemDarkMode?(): boolean

  // -- Observability --
  logger: Logger
  isDebugMode: boolean
  getLogFilePath?(): string | undefined
  captureError?(error: Error): void

  // -- Apple's on-device model (Electron on macOS 26+ only) --
  onDeviceModel?: OnDeviceModel
}

// ── Logger helpers ──────────────────────────────────────────────────────────

/** Console-based Logger for use before platform initialization. */
export const CONSOLE_LOGGER: Logger = {
  info: (...args: unknown[]) => console.log(...args),
  warn: (...args: unknown[]) => console.warn(...args),
  error: (...args: unknown[]) => console.error(...args),
  debug: (...args: unknown[]) => console.debug(...args),
}

/** Create a Logger that prefixes every message with [scope]. */
export function createScopedLogger(base: Logger, scope: string): Logger {
  return {
    info: (...args: unknown[]) => base.info(`[${scope}]`, ...args),
    warn: (...args: unknown[]) => base.warn(`[${scope}]`, ...args),
    error: (...args: unknown[]) => base.error(`[${scope}]`, ...args),
    debug: (...args: unknown[]) => base.debug(`[${scope}]`, ...args),
  }
}
