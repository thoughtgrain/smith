/**
 * Smith's optional modules (config/smith-modules.ts) as seen from the renderer. Every
 * component that reads them shares one fetch, and a change from Settings reaches all of
 * them through `notifySmithModulesChanged`.
 */
import { useEffect, useState } from 'react'
import type { SmithModules, SmithModulesState } from '@craft-agent/shared/config/smith-modules'

type Modules = Required<SmithModules>

/**
 * Until the server answers: Claude sign-in counts as off (nothing appears and then vanishes), and
 * the features as on, their default, so most people never see them flicker in.
 */
const ALL_OFF: Modules = { claude: false, writing: true, workbench: true, draw: true, shopping: true, feed: true }
const CHANGED_EVENT = 'smith:modules-changed'

let cached: Modules | null = null
let inflight: Promise<Modules> | null = null

function load(): Promise<Modules> {
  if (!inflight) {
    inflight = Promise.resolve(window.electronAPI?.getSmithModules?.())
      .then((state?: SmithModulesState) => (cached = { ...ALL_OFF, ...(state?.modules ?? {}) }))
      .catch(() => ALL_OFF)
      .finally(() => { inflight = null })
  }
  return inflight
}

export function notifySmithModulesChanged(next: Modules): void {
  cached = next
  window.dispatchEvent(new CustomEvent<Modules>(CHANGED_EVENT, { detail: next }))
}

export function useSmithModules(): Modules {
  const [modules, setModules] = useState<Modules>(cached ?? ALL_OFF)
  useEffect(() => {
    let live = true
    void load().then((m) => { if (live) setModules(m) })
    const onChange = (event: Event) => setModules((event as CustomEvent<Modules>).detail)
    window.addEventListener(CHANGED_EVENT, onChange)
    return () => { live = false; window.removeEventListener(CHANGED_EVENT, onChange) }
  }, [])
  return modules
}

/** Settings pages that belong to a feature module, hidden while it's off */
const FEATURE_SETTINGS: Record<string, keyof Modules> = { writing: 'writing', workbench: 'workbench' }

export function settingsPageVisible(id: string, modules: Modules): boolean {
  const owner = FEATURE_SETTINGS[id]
  return owner === undefined || modules[owner]
}
