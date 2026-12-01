/**
 * Recent projects, kept in Smith's config folder (`workbench/projects.json`), never in the repo.
 * Project settings that should travel with the code go in `.workbench/project.json` instead.
 */

import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { ScanResult } from './scan'

export interface ProjectRecord {
  /** Stable id from the folder path */
  id: string
  root: string
  name: string
  openedAt: number
  /** The canvas file open last time */
  lastFile?: string
  /** A short summary from the last scan, for the home grid */
  summary?: { framework: string; styling: string; files: number; jj: boolean }
}

export const MAX_RECENT = 24

export function projectId(root: string): string {
  return createHash('sha256').update(path.resolve(root)).digest('hex').slice(0, 16)
}

export class ProjectRegistry {
  private chain: Promise<unknown> = Promise.resolve()

  constructor(private readonly dir: string) {}

  private get file(): string {
    return path.join(this.dir, 'projects.json')
  }

  async list(): Promise<ProjectRecord[]> {
    try {
      const data = JSON.parse(await readFile(this.file, 'utf8')) as { projects?: ProjectRecord[] }
      const projects = Array.isArray(data.projects) ? data.projects : []
      return projects
        .filter(p => p && typeof p.root === 'string' && typeof p.id === 'string')
        .sort((a, b) => b.openedAt - a.openedAt)
    } catch {
      return []
    }
  }

  async get(id: string): Promise<ProjectRecord | null> {
    return (await this.list()).find(p => p.id === id) ?? null
  }

  /** One write at a time, through a temp file, so two quick opens never lose each other */
  private update(fn: (projects: ProjectRecord[]) => ProjectRecord[]): Promise<ProjectRecord[]> {
    const run = this.chain.then(async () => {
      const next = fn(await this.list()).slice(0, MAX_RECENT)
      await mkdir(this.dir, { recursive: true })
      const tmp = `${this.file}.${process.pid}.tmp`
      await writeFile(tmp, JSON.stringify({ projects: next }, null, 2), 'utf8')
      await rename(tmp, this.file)
      return next
    })
    this.chain = run.catch(() => {})
    return run
  }

  async touch(scan: ScanResult, now = Date.now()): Promise<ProjectRecord> {
    const id = projectId(scan.root)
    const record: ProjectRecord = {
      id, root: scan.root, name: scan.name, openedAt: now,
      summary: { framework: scan.framework, styling: scan.styling, files: scan.canvasFiles.length, jj: scan.jj },
    }
    await this.update(projects => {
      const old = projects.find(p => p.id === id)
      return [{ ...record, ...(old?.lastFile ? { lastFile: old.lastFile } : {}) }, ...projects.filter(p => p.id !== id)]
    })
    return record
  }

  async setLastFile(id: string, file: string): Promise<void> {
    await this.update(projects => projects.map(p => (p.id === id ? { ...p, lastFile: file } : p)))
  }

  async remove(id: string): Promise<void> {
    await this.update(projects => projects.filter(p => p.id !== id))
  }

  /** Whether each project's folder is still there, for the home grid's "Folder not found" */
  static missing(record: ProjectRecord): boolean {
    return !existsSync(record.root)
  }
}
