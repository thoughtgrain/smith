/**
 * New project (docs/workbench/plan.md → Decisions: "New projects open on a blank canvas. It asks no
 * framework questions."): a small React + Tailwind v4 project on Vite, written into an empty folder
 * I picked, with one blank page to start on.
 *
 * It writes files only. Installing the dependencies downloads them, so that waits for me to ask
 * (Install on the canvas, `installDependencies`); until then the canvas uses Smith's own copy of
 * Tailwind to style the page (render/tailwind-css.ts).
 */

import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

/** The page the canvas opens on */
export const NEW_PROJECT_PAGE = 'src/App.tsx'

/** Names an empty folder may still hold */
const IGNORABLE = new Set(['.DS_Store', '.git', '.jj', 'Thumbs.db', '.gitkeep'])

function packageName(folder: string): string {
  const base = path.basename(path.resolve(folder)).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[-._]+|[-._]+$/g, '')
  return base || 'my-project'
}

/** The files, by path relative to the project root. Pure, so a test can read exactly what's written */
export function newProjectFiles(folder: string): Record<string, string> {
  const name = packageName(folder)
  return {
    'package.json': `${JSON.stringify({
      name,
      private: true,
      version: '0.1.0',
      type: 'module',
      scripts: { dev: 'vite', build: 'tsc --noEmit && vite build', preview: 'vite preview' },
      dependencies: { react: '^19.2.0', 'react-dom': '^19.2.0' },
      devDependencies: {
        '@tailwindcss/vite': '^4.1.18',
        '@types/react': '^19.2.0',
        '@types/react-dom': '^19.2.0',
        '@vitejs/plugin-react': '^5.1.0',
        tailwindcss: '^4.1.18',
        typescript: '^5.9.0',
        vite: '^7.1.0',
      },
    }, null, 2)}\n`,
    'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
    'vite.config.ts': `import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
})
`,
    'tsconfig.json': `${JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        lib: ['ES2022', 'DOM', 'DOM.Iterable'],
        module: 'ESNext',
        moduleResolution: 'bundler',
        jsx: 'react-jsx',
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        isolatedModules: true,
        types: ['vite/client'],
      },
      include: ['src'],
    }, null, 2)}\n`,
    'src/main.tsx': `import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
`,
    'src/index.css': `@import "tailwindcss";

/* The project's design tokens: Workbench offers these first in the inspector */
@theme {
  --color-paper: #faf8f4;
  --color-ink: #1c1b19;
  --color-muted: #6b6760;
  --color-accent: #b4432b;
  --font-sans: ui-sans-serif, system-ui, sans-serif;
  --font-serif: ui-serif, Georgia, serif;
}
`,
    [NEW_PROJECT_PAGE]: `export function App() {
  return (
    <main className="min-h-dvh bg-paper p-8 text-ink">
      <h1 className="font-serif text-4xl">Untitled</h1>
    </main>
  )
}
`,
    '.gitignore': 'node_modules\ndist\n.DS_Store\n',
  }
}

/** Whether a folder is empty enough to start a project in (dotfolders like .git are fine) */
export function folderIsEmpty(folder: string): boolean {
  if (!existsSync(folder)) return true
  return readdirSync(folder).every(name => IGNORABLE.has(name))
}

/** Writes the new project into `folder`, which must be empty. Returns the files written */
export async function createProject(folder: string): Promise<string[]> {
  const root = path.resolve(folder)
  if (!folderIsEmpty(root)) throw new Error('Pick an empty folder for a new project (this one already has files)')
  const files = newProjectFiles(root)
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel)
    await mkdir(path.dirname(abs), { recursive: true })
    await writeFile(abs, content, { encoding: 'utf8', flag: 'wx' })
  }
  return Object.keys(files)
}

export interface InstallResult {
  ok: boolean
  /** Which tool ran: bun, pnpm, yarn or npm */
  tool: string
  /** The end of its output, for when it fails */
  output: string
}

/** The package manager the project uses (by its lockfile), else bun when it's on PATH, else npm */
export function packageManager(root: string, onPath: (cmd: string) => boolean): string {
  if (existsSync(path.join(root, 'bun.lock')) || existsSync(path.join(root, 'bun.lockb'))) return 'bun'
  if (existsSync(path.join(root, 'pnpm-lock.yaml'))) return 'pnpm'
  if (existsSync(path.join(root, 'yarn.lock'))) return 'yarn'
  if (existsSync(path.join(root, 'package-lock.json'))) return 'npm'
  return onPath('bun') ? 'bun' : 'npm'
}

export const INSTALL_TIMEOUT_MS = 10 * 60_000

/** Runs the project's install (it downloads packages, so only when I ask) */
export function installDependencies(root: string, tool: string): Promise<InstallResult> {
  return new Promise(resolve => {
    const child = spawn(tool, ['install'], { cwd: root, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    const keep = (d: Buffer) => { output = (output + String(d)).slice(-8000) }
    child.stdout.on('data', keep)
    child.stderr.on('data', keep)
    const timer = setTimeout(() => child.kill('SIGTERM'), INSTALL_TIMEOUT_MS)
    child.on('error', err => { clearTimeout(timer); resolve({ ok: false, tool, output: `${tool} couldn't run: ${err.message}` }) })
    child.on('close', code => { clearTimeout(timer); resolve({ ok: code === 0, tool, output: output.trim().slice(-2000) }) })
  })
}
