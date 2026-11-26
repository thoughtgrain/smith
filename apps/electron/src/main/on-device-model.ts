/**
 * Apple's on-device model (Foundation Models, macOS 26+) for the Writing view, from the native addon in
 * native/on-device-model.swift. Server-core's writing handlers reach it through
 * `PlatformServices.onDeviceModel`, so the daily prompt, quick actions and the Margin can run on
 * the Mac's own model with nothing leaving it.
 *
 * Everything is optional: no addon (another platform, an older Xcode), macOS before 26, or Apple
 * Intelligence off → `availability()` says why, and the Writing view uses a local model instead.
 */

import { join } from 'path'
import type { OnDeviceModel, OnDeviceAvailability, OnDeviceShape } from '@craft-agent/server-core/runtime'
import { mainLog } from './logger'

export interface OnDeviceAddon {
  availability(): number
  respond(id: number, prompt: string, instructions: string | null, maxTokens: number, shape: number): Promise<string>
  cancel(id: number): void
}

const SHAPES: Record<OnDeviceShape, number> = { text: 0, marginAction: 1, marginFinal: 2, feedRating: 3, feedQuery: 4, feedPattern: 5 }
let nextRequest = 0

const CODES: Record<number, OnDeviceAvailability> = {
  0: 'available',
  1: 'deviceNotEligible',
  2: 'appleIntelligenceNotEnabled',
  3: 'modelNotReady',
  4: 'unavailable',
  5: 'unsupported',
}

let addon: OnDeviceAddon | null | undefined

function load(): OnDeviceAddon | null {
  if (addon !== undefined) return addon
  addon = null
  if (process.platform !== 'darwin') return addon
  try {
    // A computed path, so esbuild leaves it to Node's require (like window-glass.node)
    addon = require(join(__dirname, 'native', 'on-device-model.node')) as OnDeviceAddon
  } catch (error) {
    mainLog.info('On-device model addon not loaded; the Writing view uses a local model:', error instanceof Error ? error.message : String(error))
  }
  return addon
}

export function createOnDeviceModel(): OnDeviceModel | undefined {
  if (process.platform !== 'darwin') return undefined
  return wrapOnDeviceAddon(load)
}

/**
 * The model over an addon (`getAddon` returns null when it isn't built). Split out so the
 * cancel path can be tested with a fake addon.
 */
export function wrapOnDeviceAddon(getAddon: () => OnDeviceAddon | null): OnDeviceModel {
  return {
    name: 'Apple on-device model',
    availability() {
      try {
        const native = getAddon()
        return native ? CODES[native.availability()] ?? 'unavailable' : 'unsupported'
      } catch (error) {
        mainLog.warn('On-device model availability check failed:', error)
        return 'unavailable'
      }
    },
    async respond(prompt, options = {}) {
      const native = getAddon()
      if (!native) throw new Error('The on-device model addon is not built')
      const id = ++nextRequest
      const { signal } = options
      const reason = () => (signal?.reason instanceof Error ? signal.reason : new Error('The on-device request was cancelled'))
      if (signal?.aborted) throw reason()
      const answer = native.respond(id, prompt, options.instructions ?? null, options.maxTokens ?? 0, SHAPES[options.shape ?? 'text'])
      if (!signal) return answer
      // Aborting cancels the model's work and rejects at once; the native promise settles later
      // (with a cancellation error) and is absorbed here, so it never goes unhandled
      return new Promise<string>((resolve, reject) => {
        const onAbort = () => {
          native.cancel(id)
          reject(reason())
        }
        signal.addEventListener('abort', onAbort, { once: true })
        answer.then(
          text => { signal.removeEventListener('abort', onAbort); resolve(text) },
          error => { signal.removeEventListener('abort', onAbort); reject(error) },
        )
      })
    },
  }
}
