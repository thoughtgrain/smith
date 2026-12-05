/**
 * The project's own dev server, for the browser round trip: started when I open the project in a
 * browser, one per project, stopped when I stop it or Smith quits. Workbench runs the project's
 * `dev` script with its package manager and reads the local URL from what it prints (Vite, Next,
 * and most others print `http://localhost:<port>`).
 *
 * It needs the project's packages installed; without them it says so instead of starting.
 */

import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

export const DEV_SERVER_START_TIMEOUT_MS = 60_000

/** The first local URL a dev server prints */
export function findLocalUrl(output: string): string | null {
  // eslint-disable-next-line no-control-regex
  const plain = output.replace(/\u001b\[[0-9;]*m/g, '')
  const m = /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d{2,5}\/?[^\s]*/.exec(plain)
  return m ? m[0].replace(/[.,;)]+$/, '') : null
}

export interface DevServer {
  root: string
  url: string
  tool: string
  pid: number | undefined
}

interface Running extends DevServer {
  child: ChildProcess
}

export class DevServers {
  private readonly running = new Map<string, Running>()
  private readonly starting = new Map<string, Promise<DevServer>>()

  constructor() {
    // Nothing outlives Smith: a dev server started here stops with it
    const stopAll = () => this.stopAll()
    ;(process as unknown as NodeJS.EventEmitter).once('exit', stopAll)
  }

  get(root: string): DevServer | null {
    const r = this.running.get(path.resolve(root))
    return r && r.child.exitCode === null ? { root: r.root, url: r.url, tool: r.tool, pid: r.pid } : null
  }

  /** Starts the project's dev server, or returns the one already running */
  start(root: string, tool: string): Promise<DevServer> {
    const key = path.resolve(root)
    const live = this.get(key)
    if (live) return Promise.resolve(live)
    const pending = this.starting.get(key)
    if (pending) return pending

    const pkgPath = path.join(key, 'package.json')
    let scripts: Record<string, string> = {}
    try {
      scripts = (JSON.parse(readFileSync(pkgPath, 'utf8')) as { scripts?: Record<string, string> }).scripts ?? {}
    } catch {
      return Promise.reject(new Error('The project has no package.json, so there is no dev server to start'))
    }
    if (!scripts.dev) return Promise.reject(new Error('The project\'s package.json has no "dev" script to start'))
    if (!existsSync(path.join(key, 'node_modules'))) {
      return Promise.reject(new Error("The project's packages aren't installed yet. Install them first, then open it in the browser."))
    }

    const started = new Promise<DevServer>((resolve, reject) => {
      const child = spawn(tool, ['run', 'dev'], {
        cwd: key,
        // BROWSER=none: Vite and CRA would open the system browser otherwise
        env: { ...process.env, BROWSER: 'none', FORCE_COLOR: '0' },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      })
      let output = ''
      const timer = setTimeout(() => {
        this.kill(child)
        reject(new Error(`The dev server didn't print a local address within ${DEV_SERVER_START_TIMEOUT_MS / 1000} s. Last output: ${output.slice(-300)}`))
      }, DEV_SERVER_START_TIMEOUT_MS)
      const onData = (d: Buffer) => {
        output = (output + String(d)).slice(-20_000)
        const url = findLocalUrl(output)
        if (url && !this.running.has(key)) {
          clearTimeout(timer)
          const server: Running = { root: key, url, tool, pid: child.pid, child }
          this.running.set(key, server)
          resolve({ root: key, url, tool, pid: child.pid })
        }
      }
      child.stdout?.on('data', onData)
      child.stderr?.on('data', onData)
      child.on('error', err => { clearTimeout(timer); reject(new Error(`${tool} couldn't run: ${err.message}`)) })
      child.on('exit', code => {
        clearTimeout(timer)
        this.running.delete(key)
        reject(new Error(`The dev server stopped (exit ${code}). ${output.slice(-300)}`))
      })
    })
    this.starting.set(key, started)
    started.finally(() => this.starting.delete(key)).catch(() => undefined)
    return started
  }

  stop(root: string): boolean {
    const key = path.resolve(root)
    const r = this.running.get(key)
    if (!r) return false
    this.kill(r.child)
    this.running.delete(key)
    return true
  }

  stopAll(): void {
    for (const r of this.running.values()) this.kill(r.child)
    this.running.clear()
  }

  /** The whole process group, so the server's own children (esbuild, workers) stop too */
  private kill(child: ChildProcess): void {
    try {
      if (child.pid && process.platform !== 'win32') process.kill(-child.pid, 'SIGTERM')
      else child.kill('SIGTERM')
    } catch {
      try { child.kill('SIGTERM') } catch { /* already gone */ }
    }
  }
}
