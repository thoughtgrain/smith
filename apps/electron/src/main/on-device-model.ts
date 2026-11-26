/**
 * Apple's on-device model (Foundation Models, macOS 26+) for Newt, from the native addon in
 * native/on-device-model.swift. Server-core's writing handlers reach it through
 * `PlatformServices.onDeviceModel`, so the daily prompt, quick actions and the Margin can run on
 * the Mac's own model with nothing leaving it.
 *
 * Everything is optional: no addon (another platform, an older Xcode), macOS before 26, or Apple
 * Intelligence off → `availability()` says why, and Newt uses a local model instead.
 */

import { join } from 'path'
import type { OnDeviceModel, OnDeviceAvailability } from '@craft-agent/server-core/runtime'
import { mainLog } from './logger'

interface OnDeviceAddon {
  availability(): number
  respond(prompt: string, instructions?: string | null, maxTokens?: number): Promise<string>
}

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
    mainLog.info('On-device model addon not loaded; Newt uses a local model:', error instanceof Error ? error.message : String(error))
  }
  return addon
}

export function createOnDeviceModel(): OnDeviceModel | undefined {
  if (process.platform !== 'darwin') return undefined
  return {
    name: 'Apple on-device model',
    availability() {
      try {
        const native = load()
        return native ? CODES[native.availability()] ?? 'unavailable' : 'unsupported'
      } catch (error) {
        mainLog.warn('On-device model availability check failed:', error)
        return 'unavailable'
      }
    },
    async respond(prompt, options = {}) {
      const native = load()
      if (!native) throw new Error('The on-device model addon is not built')
      return native.respond(prompt, options.instructions ?? null, options.maxTokens ?? 0)
    },
  }
}
