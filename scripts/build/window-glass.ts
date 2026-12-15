/**
 * Compiles the Liquid Glass addon (`apps/electron/src/main/native/window-glass.m`) to
 * `apps/electron/dist/native/window-glass.node`, shipped with the rest of `dist/`. macOS only;
 * needs the Xcode Command Line Tools.
 *
 * Built the same way as quick-ask-input.node: plain clang against the N-API headers, universal,
 * macOS 12 minimum. NSGlassEffectView is looked up at runtime, so any SDK works.
 *
 * Optional in both dev and build: without it, windows keep the NSVisualEffectView vibrancy they
 * had before (src/main/window-glass.ts).
 */

import { spawn } from 'bun'
import { existsSync, mkdirSync } from 'fs'
import { dirname, join } from 'path'

export const WINDOW_GLASS_SOURCE = 'apps/electron/src/main/native/window-glass.m'
export const WINDOW_GLASS_OUTPUT = 'apps/electron/dist/native/window-glass.node'

export async function compileWindowGlass(rootDir: string): Promise<string> {
  const source = join(rootDir, WINDOW_GLASS_SOURCE)
  const output = join(rootDir, WINDOW_GLASS_OUTPUT)
  const headers = join(rootDir, 'node_modules/node-api-headers/include')
  if (!existsSync(join(headers, 'node_api.h'))) {
    throw new Error(`node-api-headers not found in the root node_modules (${headers}). Run 'bun install'.`)
  }
  mkdirSync(dirname(output), { recursive: true })
  const proc = spawn({
    cmd: [
      'xcrun', 'clang',
      '-O2', '-Wall', '-Wextra',
      '-arch', 'arm64', '-arch', 'x86_64',
      '-mmacosx-version-min=12.0',
      '-I', headers,
      '-bundle', '-undefined', 'dynamic_lookup',
      '-framework', 'AppKit',
      '-o', output,
      '-x', 'objective-c', '-fobjc-arc', source,
    ],
    cwd: rootDir,
    stdout: 'inherit',
    stderr: 'inherit',
  })
  const exitCode = await proc.exited
  if (exitCode !== 0) throw new Error(`clang exited with ${exitCode} (are the Xcode Command Line Tools installed? xcode-select --install)`)
  if (!existsSync(output)) throw new Error(`clang produced no ${output}`)
  return output
}
