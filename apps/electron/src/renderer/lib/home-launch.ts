/**
 * Whether a window opens on Home (Settings › Home › Open Home when Smith starts).
 *
 * The setting lives on the server, but the first route has to be picked before any request comes
 * back, so the window keeps a copy in localStorage, updated whenever Settings or Home reads it.
 * sessionStorage marks a window that has already opened once: a reload (⌘R) keeps its place, a new
 * window or a new launch starts on Home.
 *
 * localStorage only holds that copy: config.json stays the source of truth, but its answer arrives
 * after the first route is picked.
 */
/* eslint-disable smith/no-localstorage */

const OPEN_ON_LAUNCH_KEY = 'smith.home.openOnLaunch'
const OPENED_KEY = 'smith.home.windowOpened'

export function rememberHomeOnLaunch(on: boolean): void {
  try {
    window.localStorage.setItem(OPEN_ON_LAUNCH_KEY, on ? '1' : '0')
  } catch {
    // storage unavailable: the default (on) stands
  }
}

function openOnLaunch(): boolean {
  try {
    return window.localStorage.getItem(OPEN_ON_LAUNCH_KEY) !== '0'
  } catch {
    return true
  }
}

/**
 * True the first time a window asks, when Home should open there. Later calls in the same window
 * (a reload) return false.
 */
export function takeLaunchHome(): boolean {
  let first = true
  try {
    first = window.sessionStorage.getItem(OPENED_KEY) === null
    window.sessionStorage.setItem(OPENED_KEY, '1')
  } catch {
    first = true
  }
  return first && openOnLaunch()
}

/** Where a window with nothing in its URL starts. */
export function homeIsDefault(): boolean {
  return openOnLaunch()
}
