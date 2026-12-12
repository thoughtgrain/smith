import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseJsx } from '../src/adapters/react-jsx/parse'
import { buildControls, changeControl, createMerge, currentValue } from '../src/inspector/controls'
import { openDocument, writeEdits } from '../src/project/document'
import { ProjectRegistry, projectId } from '../src/project/registry'
import { matchComponents, scanProject } from '../src/project/scan'
import { collectClasses, enclosingName, renderNode } from '../src/render/html'
import { fixture } from './helpers'

const THEME = `@import "tailwindcss";\n\n@theme {\n  --text-body: 15px;\n  --text-meta: 12px;\n  --color-ink: #23211d;\n  --color-paper: #f4f1ea;\n  --color-red: #c8402d;\n}\n`
const SMITH_TAILWIND = path.resolve(import.meta.dir, '../../../node_modules/tailwindcss')

/** A small React + Tailwind v4 project with a shadcn-style dialog and a hand-rolled menu */
function makeProject(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'wb-project-'))
  mkdirSync(path.join(root, 'src/components/ui'), { recursive: true })
  mkdirSync(path.join(root, 'node_modules'), { recursive: true })
  symlinkSync(SMITH_TAILWIND, path.join(root, 'node_modules/tailwindcss'))
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'fieldnote', dependencies: { react: '19', '@radix-ui/react-dialog': '1' }, devDependencies: { vite: '7', tailwindcss: '4' } }))
  writeFileSync(path.join(root, 'src/app.css'), THEME)
  writeFileSync(path.join(root, 'src/components/Card.tsx'), fixture('Card.tsx'))
  writeFileSync(path.join(root, 'src/components/ui/dialog.tsx'), `import * as DialogPrimitive from "@radix-ui/react-dialog";\nexport function DialogContent() { return <DialogPrimitive.Content className="p-6" />; }\nexport { DialogPrimitive as Dialog };\n`)
  writeFileSync(path.join(root, 'src/components/ActionMenu.tsx'), `export function ActionMenu() { return <ul role="menu" className="flex flex-col"><li role="menuitem">Edit</li></ul>; }\n`)
  writeFileSync(path.join(root, 'src/components/Card.test.tsx'), `test('x', () => {})\n`)
  return root
}

describe('rendering IR to HTML', () => {
  const source = fixture('Card.tsx')
  const { roots } = parseJsx(source, 'Card.tsx')
  const html = renderNode(roots[0]!, { source })

  test('every element carries its id and classes', () => {
    expect(html).toStartWith('<article data-wb-id="r0" class="flex flex-col overflow-hidden rounded-2xl bg-paper">')
    expect(html).toContain('<p data-wb-id="r0.1.0" class="text-body text-ink">')
  })

  test('expressions show their source and images get a placeholder', () => {
    expect(html).toContain('<span data-wb-expr>object.description</span>')
    expect(html).toMatch(/<img data-wb-id="r0.0"[^>]*src="data:image\/svg\+xml/)
    expect(html).not.toContain('object.image')
  })

  test('drops handlers, scripts and unsafe URLs', () => {
    const { roots: r } = parseJsx(`const X = () => <div onClick={go}><a href="javascript:alert(1)">x</a><script>bad()</script><a href="/ok">y</a></div>`, 'X.tsx')
    const out = renderNode(r[0]!)
    expect(out).not.toContain('onClick')
    expect(out).not.toContain('javascript:')
    expect(out).not.toContain('<script')
    expect(out).toContain('href="/ok"')
  })

  test('escapes text', () => {
    const { roots: r } = parseJsx(`const X = () => <p>{"<b>&</b>"}</p>`, 'X.tsx')
    expect(renderNode(r[0]!)).toContain('&lt;b&gt;&amp;&lt;/b&gt;')
  })

  test('collects classes and names the frame after its component', () => {
    expect(collectClasses(roots)).toContain('text-meta')
    expect(enclosingName(source, roots[0]!.sourceRef.start)).toBe('CollectionCard')
  })
})

describe('scanning a project', () => {
  test('finds the stack, styling, library, components and repo state', () => {
    const scan = scanProject(makeProject())
    expect(scan).toMatchObject({ name: 'fieldnote', framework: 'react', tooling: ['Vite'], styling: 'tailwind-v4', tailwindEntries: ['src/app.css'], libraries: ['Radix'], git: false, jj: false })
    expect(scan.canvasFiles).toEqual(['src/components/ActionMenu.tsx', 'src/components/Card.tsx', 'src/components/ui/dialog.tsx'])
    expect(scan.components).toContainEqual({ pattern: 'dialog', file: 'src/components/ui/dialog.tsx', name: 'Dialog', library: 'Radix', because: 'exports Dialog, built on Radix' })
    expect(scan.components).toContainEqual({ pattern: 'menu', file: 'src/components/ActionMenu.tsx', name: 'ActionMenu', because: 'exports ActionMenu' })
  })

  test('a file named for a pattern maps even when its exports aren\'t', () => {
    expect(matchComponents('ui/tabs.tsx', 'export function TabsRoot() {}')[0]).toMatchObject({ pattern: 'tabs', name: 'TabsRoot' })
  })
})

describe('the inspector', () => {
  const controls = buildControls({ text: ['body', 'meta'], color: ['ink', 'paper'] })
  const get = (id: string) => controls.find(c => c.id === id)!

  test('reads each control\'s class, telling a size from a colour', () => {
    const classes = ['text-body', 'text-ink', 'p-4', 'md:p-8']
    expect(currentValue(get('textSize'), classes)).toBe('text-body')
    expect(currentValue(get('textColor'), classes)).toBe('text-ink')
    expect(currentValue(get('padding'), classes)).toBe('p-4')
  })

  test('a change gives the preview classes and the op to write', () => {
    expect(changeControl(get('padding'), 'r0.1', ['flex', 'p-4', 'md:p-8'], 'p-6')).toEqual({
      classes: ['flex', 'md:p-8', 'p-6'],
      op: { op: 'setClasses', id: 'r0.1', add: ['p-6'], remove: ['p-4'] },
    })
    expect(changeControl(get('padding'), 'r0.1', ['p-4'], 'p-4')).toBeNull()
    // A class drops the ones it overrides, as the write does
    expect(changeControl(get('paddingY'), 'r0', ['flex', 'pt-20', 'pb-16', 'md:pt-8'], 'py-6')).toEqual({
      classes: ['flex', 'md:pt-8', 'py-6'],
      op: { op: 'setClasses', id: 'r0', add: ['py-6'], remove: ['pt-20', 'pb-16'] },
    })
    // The project's names keep a size and a colour apart
    const merge = createMerge({ text: ['body', 'meta'], color: ['ink', 'paper'] })
    expect(changeControl(get('textColor'), 'r0', ['text-body', 'text-ink'], 'text-paper', merge)?.classes).toEqual(['text-body', 'text-paper'])
    expect(changeControl(get('radius'), 'r0', ['rounded-2xl'], '')?.op).toEqual({ op: 'setClasses', id: 'r0', add: [], remove: ['rounded-2xl'] })
  })

  test('direction and gap only apply to flex and grid layers', () => {
    expect(get('direction').appliesTo?.(['block'])).toBe(false)
    expect(get('gap').appliesTo?.(['grid'])).toBe(true)
  })
})

describe('canvas documents', () => {
  test('open renders frames with the project\'s compiled Tailwind', async () => {
    const root = makeProject()
    const doc = await openDocument(root, 'src/components/Card.tsx', { kind: 'tailwind', entry: 'src/app.css' })
    expect(doc.frames.map(f => f.name)).toEqual(['CollectionCard'])
    expect(doc.css).toContain('.text-ink')
    expect(doc.css).toContain('--color-ink: #23211d')
    expect(doc.notes).toEqual([])
    expect(doc.theme.color).toEqual(['ink', 'paper', 'red'])
  })

  test('edits write a minimal diff and refuse a file that changed underneath', async () => {
    const root = makeProject()
    const file = 'src/components/Card.tsx'
    const doc = await openDocument(root, file, { kind: 'tailwind', entry: 'src/app.css' })
    const { document, linesChanged } = await writeEdits(root, file, doc.version, [{ op: 'setClasses', id: 'r0.1', add: ['p-6'], remove: ['p-4'] }], { kind: 'tailwind', entry: 'src/app.css' })
    expect(linesChanged).toBe(1)
    expect(readFileSync(path.join(root, file), 'utf8')).toContain('<div className="flex flex-col gap-3 p-6">')
    expect(document.css).toContain('.p-6')
    await expect(writeEdits(root, file, doc.version, [{ op: 'setText', id: 'r0.1.0', text: 'x' }])).rejects.toThrow('changed on disk')
  })

  test('paths outside the project and non-JSX files are refused', async () => {
    const root = makeProject()
    await expect(openDocument(root, '../../etc/passwd.tsx')).rejects.toThrow('outside the project')
    await expect(openDocument(root, 'src/app.css')).rejects.toThrow("isn't a JSX or TSX file")
  })
})

describe('recent projects', () => {
  test('keeps the newest first and remembers the last file', async () => {
    const registry = new ProjectRegistry(mkdtempSync(path.join(tmpdir(), 'wb-reg-')))
    const a = scanProject(makeProject())
    const b = scanProject(makeProject())
    await registry.touch(a, 1)
    await registry.touch(b, 2)
    await registry.setLastFile(projectId(a.root), 'src/components/Card.tsx')
    await registry.touch(a, 3)
    const list = await registry.list()
    expect(list.map(p => p.root)).toEqual([a.root, b.root])
    expect(list[0]).toMatchObject({ lastFile: 'src/components/Card.tsx', summary: { framework: 'react', styling: 'tailwind-v4', files: 3, jj: false } })
    await registry.remove(projectId(b.root))
    expect((await registry.list()).length).toBe(1)
  })
})
