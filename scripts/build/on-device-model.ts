/**
 * Compiles the Writing view's on-device model addon (`apps/electron/src/main/native/on-device-model.swift`
 * plus its N-API glue, `on-device-model.c`) to `apps/electron/dist/native/on-device-model.node`.
 * macOS only; needs Xcode 26 (or its Command Line Tools) for the FoundationModels SDK.
 *
 * Per architecture: clang compiles the glue to an object, swiftc compiles the Swift and links
 * both into a loadable library with the N-API symbols left to Node (`-undefined dynamic_lookup`).
 * lipo then joins arm64 and x86_64. FoundationModels is weak-linked with a macOS 12 deployment
 * target, so the addon loads on older macOS and reports that the model needs macOS 26.
 *
 * Optional in dev and build, like the Liquid Glass addon: without it, the Writing view uses a local model
 * from Settings → Writing (src/main/on-device-model.ts).
 */

import { spawn } from 'bun'
import { existsSync, mkdirSync, rmSync } from 'fs'
import { dirname, join } from 'path'

export const ON_DEVICE_SWIFT = 'apps/electron/src/main/native/on-device-model.swift'
export const ON_DEVICE_GLUE = 'apps/electron/src/main/native/on-device-model.c'
export const ON_DEVICE_OUTPUT = 'apps/electron/dist/native/on-device-model.node'

const ARCHS = ['arm64', 'x86_64'] as const

async function run(cmd: string[], cwd: string, what: string): Promise<void> {
  const proc = spawn({ cmd, cwd, stdout: 'inherit', stderr: 'inherit' })
  const code = await proc.exited
  if (code !== 0) throw new Error(`${what} exited with ${code} (Xcode 26 or its Command Line Tools needed: xcode-select --install)`)
}

export async function compileOnDeviceModel(rootDir: string): Promise<string> {
  const swift = join(rootDir, ON_DEVICE_SWIFT)
  const glue = join(rootDir, ON_DEVICE_GLUE)
  const output = join(rootDir, ON_DEVICE_OUTPUT)
  const headers = join(rootDir, 'node_modules/node-api-headers/include')
  if (!existsSync(join(headers, 'node_api.h'))) {
    throw new Error(`node-api-headers not found in the root node_modules (${headers}). Run 'bun install'.`)
  }
  const work = join(dirname(output), '.on-device-build')
  mkdirSync(work, { recursive: true })
  const slices: string[] = []
  try {
    for (const arch of ARCHS) {
      const target = `${arch}-apple-macos12.0`
      const glueObject = join(work, `glue-${arch}.o`)
      const slice = join(work, `on-device-${arch}.node`)
      await run(['xcrun', 'clang', '-c', '-O2', '-Wall', '-Wextra', '-target', target, '-I', headers, '-o', glueObject, glue], rootDir, 'clang')
      await run([
        'xcrun', 'swiftc', '-O', '-target', target,
        '-emit-library', '-o', slice,
        swift, glueObject,
        '-Xlinker', '-undefined', '-Xlinker', 'dynamic_lookup',
        '-Xlinker', '-weak_framework', '-Xlinker', 'FoundationModels',
      ], rootDir, 'swiftc')
      slices.push(slice)
    }
    mkdirSync(dirname(output), { recursive: true })
    await run(['xcrun', 'lipo', '-create', '-output', output, ...slices], rootDir, 'lipo')
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
  if (!existsSync(output)) throw new Error(`No ${output} was produced`)
  return output
}

// `bun run electron:build:on-device` (scripts/smith-mac-setup.sh uses it): build only the addon
if (import.meta.main) {
  const root = join(import.meta.dir, '..', '..')
  try {
    console.log(`Built ${await compileOnDeviceModel(root)}`)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  }
}
