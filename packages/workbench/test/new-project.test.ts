import { describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseJsx } from '../src/adapters/react-jsx/parse'
import { NEW_PROJECT_PAGE, createProject, folderIsEmpty, newProjectFiles, packageManager } from '../src/project/new-project'
import { openDocument } from '../src/project/document'
import { scanProject } from '../src/project/scan'

const fresh = (name = 'My Shop') => path.join(mkdtempSync(path.join(tmpdir(), 'wb-new-')), name)

describe('new project', () => {
  test('writes a small React + Tailwind v4 project named after the folder', async () => {
    const root = fresh()
    const written = await createProject(root)
    expect(written).toContain(NEW_PROJECT_PAGE)
    const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
    expect(pkg.name).toBe('my-shop')
    expect(Object.keys(pkg.dependencies)).toEqual(['react', 'react-dom'])
    expect(readFileSync(path.join(root, 'src/index.css'), 'utf8')).toContain('@import "tailwindcss";')
    // Every source file it writes parses
    for (const [file, text] of Object.entries(newProjectFiles(root))) if (file.endsWith('.tsx')) parseJsx(text, file)
  })

  test("Workbench reads it as React with Tailwind v4, and the blank page opens styled before any install", async () => {
    const root = fresh()
    await createProject(root)
    const scan = scanProject(root)
    expect(scan.framework).toBe('react')
    expect(scan.styling).toBe('tailwind-v4')
    expect(scan.canvasFiles).toContain(NEW_PROJECT_PAGE)
    const doc = await openDocument(root, NEW_PROJECT_PAGE, scan.tailwindEntries[0])
    expect(doc.needsInstall).toBe(true)
    expect(doc.css).toContain('--color-paper')
    expect(doc.frames).toHaveLength(1)
  })

  test('refuses a folder that already has files, and allows one holding only .git', async () => {
    const root = fresh()
    await createProject(root)
    await expect(createProject(root)).rejects.toThrow('empty folder')
    const gitOnly = mkdtempSync(path.join(tmpdir(), 'wb-new-'))
    writeFileSync(path.join(gitOnly, '.DS_Store'), '')
    expect(folderIsEmpty(gitOnly)).toBe(true)
  })

  test('installs with the lockfile the project has, else bun when present, else npm', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'wb-pm-'))
    expect(packageManager(root, () => false)).toBe('npm')
    expect(packageManager(root, cmd => cmd === 'bun')).toBe('bun')
    writeFileSync(path.join(root, 'pnpm-lock.yaml'), '')
    expect(packageManager(root, cmd => cmd === 'bun')).toBe('pnpm')
  })
})
