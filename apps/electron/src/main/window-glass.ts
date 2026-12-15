/**
 * Liquid Glass for app windows on macOS 26+, and the system display settings the renderer needs
 * to draw its own glass surfaces correctly.
 *
 * - The window canvas (sidebar, top bar, the gaps between panels) is real NSGlassEffectView,
 *   from native/window-glass.m, in place of the vibrancy view. The system draws it, so it follows
 *   the Liquid Glass setting (Clear / Tinted), Reduce Transparency, Increase Contrast and
 *   light/dark without help. The window itself is created exactly as before (vibrancy, not
 *   `transparent`), so it keeps its native frame, resizing, shadow and rounded corners.
 * - Menus, popovers and floating controls sit inside the web contents, above the native view, so
 *   they're CSS (packages/ui/src/styles/base.css, "Liquid Glass"). For those the renderer needs
 *   Reduce Transparency and Increase Contrast from here, pushed on every change.
 *
 * macOS has no public API for which Liquid Glass look (Clear or Tinted) is chosen, so the CSS
 * surfaces use one fill that keeps text at 4.5:1 over any backdrop.
 *
 * Everything here is optional: no addon, an older macOS, or another platform → the window keeps
 * the NSVisualEffectView vibrancy (or Mica) it had before.
 */

import { join } from 'path'
import { nativeTheme, type BrowserWindow } from 'electron'
import type { WindowAppearance } from '../shared/types'
import { windowLog } from './logger'

interface WindowGlassAddon {
  isAvailable(): boolean
  attach(handle: Buffer): boolean
  detach(handle: Buffer): boolean
}

/** Pushed to the renderer on every change; the preload listens on the same string */
export const WINDOW_APPEARANCE_CHANNEL = 'window:appearance'
/** Launch argument for the first paint: `<reduceTransparency>,<increaseContrast>` as 0/1 */
export const WINDOW_APPEARANCE_ARG = '--smith-window-appearance='

let addon: WindowGlassAddon | null | undefined

function loadAddon(): WindowGlassAddon | null {
  if (addon !== undefined) return addon
  addon = null
  if (process.platform !== 'darwin') return addon
  try {
    // A computed path, so esbuild leaves it to Node's require (same as quick-ask-input.node)
    const addonPath = join(__dirname, 'native', 'window-glass.node')
    addon = require(addonPath) as WindowGlassAddon
  } catch (error) {
    windowLog.info('Liquid Glass addon not loaded, windows keep vibrancy:', error instanceof Error ? error.message : String(error))
  }
  return addon
}

/** True on macOS 26+ with the addon built. */
export function isWindowGlassAvailable(): boolean {
  try {
    return loadAddon()?.isAvailable() ?? false
  } catch (error) {
    windowLog.warn('Liquid Glass availability check failed:', error)
    return false
  }
}

/** Puts the glass in place of the window's vibrancy view. False → the vibrancy stays. */
export function attachWindowGlass(window: BrowserWindow): boolean {
  const glass = loadAddon()
  if (!glass || window.isDestroyed()) return false
  try {
    return glass.attach(window.getNativeWindowHandle())
  } catch (error) {
    windowLog.warn('Liquid Glass attach failed:', error)
    return false
  }
}

export function getWindowAppearance(): WindowAppearance {
  return {
    reduceTransparency: nativeTheme.prefersReducedTransparency,
    increaseContrast: nativeTheme.shouldUseHighContrastColors,
  }
}

export function windowAppearanceArg(appearance = getWindowAppearance()): string {
  return `${WINDOW_APPEARANCE_ARG}${appearance.reduceTransparency ? 1 : 0},${appearance.increaseContrast ? 1 : 0}`
}

/**
 * Sends the settings to this window whenever macOS reports a change (nativeTheme 'updated' covers
 * dark mode, Increase Contrast and Reduce Transparency). Only real changes are sent. Returns cleanup.
 */
export function watchWindowAppearance(window: BrowserWindow): () => void {
  let last = getWindowAppearance()
  const handler = () => {
    const next = getWindowAppearance()
    if (next.reduceTransparency === last.reduceTransparency && next.increaseContrast === last.increaseContrast) return
    last = next
    if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
      window.webContents.send(WINDOW_APPEARANCE_CHANNEL, next)
    }
  }
  nativeTheme.on('updated', handler)
  return () => { nativeTheme.removeListener('updated', handler) }
}
