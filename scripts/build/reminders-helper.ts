/**
 * Compiles Tasks' Reminders helper (`apps/electron/src/main/native/reminders.swift`) to
 * `apps/electron/dist/native/smith-reminders`, a small command-line program the app runs for each
 * Reminders read or write (main/reminders.ts). macOS only. EventKit ships with the Command Line
 * Tools, so full Xcode isn't needed.
 *
 * One binary per architecture, joined with lipo. The deployment target is macOS 12; on macOS 14+
 * the helper asks for full access with the newer EventKit call.
 *
 * Optional, like the other native pieces: without it, Settings › Tasks offers only Smith's own list.
 */

import { spawn } from 'bun'
import { existsSync, mkdirSync, rmSync } from 'fs'
import { dirname, join } from 'path'

export const REMINDERS_SWIFT = 'apps/electron/src/main/native/reminders.swift'
export const REMINDERS_OUTPUT = 'apps/electron/dist/native/smith-reminders'

const ARCHS = ['arm64', 'x86_64'] as const

async function run(cmd: string[], cwd: string, what: string): Promise<void> {
  const proc = spawn({ cmd, cwd, stdout: 'inherit', stderr: 'inherit' })
  const code = await proc.exited
  if (code !== 0) throw new Error(`${what} exited with ${code}`)
}

export async function compileRemindersHelper(rootDir: string): Promise<string> {
  if (process.platform !== 'darwin') throw new Error('Reminders is macOS only')
  const swift = join(rootDir, REMINDERS_SWIFT)
  const output = join(rootDir, REMINDERS_OUTPUT)
  mkdirSync(dirname(output), { recursive: true })
  const parts: string[] = []
  for (const arch of ARCHS) {
    const part = `${output}-${arch}`
    await run(['xcrun', 'swiftc', '-O', '-target', `${arch}-apple-macos12`, swift, '-o', part], rootDir, `swiftc (${arch})`)
    parts.push(part)
  }
  await run(['lipo', '-create', ...parts, '-output', output], rootDir, 'lipo')
  for (const part of parts) if (existsSync(part)) rmSync(part)
  return output
}
