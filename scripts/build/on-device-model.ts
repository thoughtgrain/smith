/**
 * Compiles the Writing view's on-device model addon (`apps/electron/src/main/native/on-device-model.swift`
 * plus its N-API glue, `on-device-model.c`) to `apps/electron/dist/native/on-device-model.node`.
 * macOS only; needs full Xcode 26. The Command Line Tools have the FoundationModels framework but
 * not its Swift macros (@Generable, @Guide), so with only them it stops early and says so.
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
  if (code !== 0) throw new Error(`${what} exited with ${code} (full Xcode 26 needed)`)
}

/**
 * Why this Mac can't build the addon, or undefined if it can try. The FoundationModels macros
 * ship with Xcode's toolchain only: with the Command Line Tools as the developer directory, swiftc
 * finds the framework and then fails on every @Generable with "plugin for module
 * 'FoundationModelsMacros' not found", hundreds of lines that hide the one useful sentence.
 */
export function onDeviceToolchainProblem(): string | undefined {
  if (process.platform !== 'darwin') return 'Apple\'s on-device model is macOS only'
  // DEVELOPER_DIR overrides the active developer directory for xcrun (smith-mac-setup.sh sets it
  // when Xcode is installed but the Command Line Tools are still selected)
  const fromEnv = process.env.DEVELOPER_DIR?.trim()
  const result = fromEnv ? { exitCode: 0, stdout: Buffer.from(fromEnv) } : Bun.spawnSync(['xcode-select', '-p'])
  const developerDir = result.stdout.toString().trim()
  if (result.exitCode !== 0 || !developerDir) return 'no developer tools (xcode-select --install, or full Xcode 26 for this addon)'
  if (!developerDir.includes('.app/')) {
    return `it needs full Xcode 26, and ${developerDir} is the Command Line Tools, which lack the FoundationModels macros (mac-setup.sh --with xcode, or sudo xcode-select -s /Applications/Xcode.app/Contents/Developer)`
  }
  return undefined
}

export async function compileOnDeviceModel(rootDir: string): Promise<string> {
  const problem = onDeviceToolchainProblem()
  if (problem) throw new Error(problem)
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
