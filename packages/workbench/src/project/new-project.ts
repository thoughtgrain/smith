/**
 * New project (docs/workbench/plan.md → Decisions: "New projects open on a blank canvas. It asks no
 * framework questions."): a small React project on Vite, styled with plain CSS, written into an
 * empty folder I picked, with one blank page to start on.
 *
 * The styling is the web platform's own, with no build step for it: design tokens as custom
 * properties in `src/tokens.css`, a few base rules in `src/index.css`, and a CSS module beside
 * each component (`App.module.css`). That's the shape Workbench's plain CSS adapter writes to
 * (styling/css/), so the first inspector change lands in a module rule.
 *
 * It writes files only. Installing the dependencies downloads them, so that waits for me to ask
 * (Install on the canvas, `installDependencies`). The canvas doesn't need them: it reads the CSS
 * straight from the files.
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
        '@types/react': '^19.2.0',
        '@types/react-dom': '^19.2.0',
        '@vitejs/plugin-react': '^5.1.0',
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
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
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
import './tokens.css'
import './index.css'
import { App } from './App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
`,
    'src/tokens.css': `/*
 * Design tokens. Everything else reads these, and Workbench offers them first in the inspector:
 * --space-* for spacing, --font-size-* and --font-weight-* for type, --color-* for colour,
 * --radius-* for corners.
 */
:root {
  --font-sans: ui-sans-serif, system-ui, sans-serif;
  --font-serif: ui-serif, Georgia, serif;

  --font-size-sm: 0.875rem;
  --font-size-base: 1rem;
  --font-size-lg: 1.25rem;
  --font-size-xl: 1.75rem;
  --font-size-2xl: 2.5rem;

  --font-weight-regular: 400;
  --font-weight-medium: 500;
  --font-weight-bold: 700;

  --space-1: 0.25rem;
  --space-2: 0.5rem;
  --space-3: 0.75rem;
  --space-4: 1rem;
  --space-6: 1.5rem;
  --space-8: 2rem;
  --space-12: 3rem;
  --space-16: 4rem;

  --color-paper: #faf8f4;
  --color-ink: #1c1b19;
  --color-muted: #6b6760;
  --color-accent: #b4432b;

  --radius-sm: 0.25rem;
  --radius-md: 0.5rem;
  --radius-lg: 1rem;
}
`,
    'src/index.css': `*,
*::before,
*::after {
  box-sizing: border-box;
}

body {
  margin: 0;
  background-color: var(--color-paper);
  color: var(--color-ink);
  font-family: var(--font-sans);
  font-size: var(--font-size-base);
  line-height: 1.5;
}

h1,
h2,
h3,
p {
  margin: 0;
}
`,
    'src/App.module.css': `.root {
  min-height: 100dvh;
  padding: var(--space-8);
}

.title {
  font-family: var(--font-serif);
  font-size: var(--font-size-2xl);
}
`,
    [NEW_PROJECT_PAGE]: `import styles from './App.module.css'

export function App() {
  return (
    <main className={styles.root}>
      <h1 className={styles.title}>Untitled</h1>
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
