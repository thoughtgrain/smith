import { describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseJsx } from '../src/adapters/react-jsx/parse'
import {
  applyModelEdit, buildAskMessage, buildEditPrompt, changesSince, checkNames, checkParse, diffFiles, listSourceFiles,
  nameIssues, newTurnId, parseEditReply, parseTscOutput, restoreChanges, takeSnapshot, TurnStore, MAX_TURNS_PER_PROJECT,
  type WorkbenchTurn,
} from '../src/agent'
import { writeSource } from '../src/project/document'
import { anchorsFor, manualAnchor, resolveFileAnchors, revertFiles } from '../src/agent'

function tempDir(prefix: string): string {
  return mkdtempSync(path.join(tmpdir(), prefix))
}

function write(root: string, rel: string, text: string): void {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
  writeFileSync(path.join(root, rel), text)
}

function project(): string {
  const root = tempDir('wb-agent-')
  write(root, 'src/App.tsx', 'export function App() {\n  return <main className="p-4">Hi</main>\n}\n')
  write(root, 'src/index.css', '@import "tailwindcss";\n')
  write(root, 'package.json', '{"name":"demo"}\n')
  write(root, 'node_modules/lib/index.js', 'module.exports = 1\n')
  write(root, 'dist/app.js', 'built\n')
  write(root, 'public/photo.png', 'not source')
  return root
}

describe('snapshot and changes', () => {
  test('the snapshot reads source and leaves installed, built and binary files out', async () => {
    const root = project()
    expect(await listSourceFiles(root)).toEqual(['package.json', 'src/App.tsx', 'src/index.css'])
  })

  test('changes since the snapshot: modified, added and deleted, with diffs and counts', async () => {
    const root = project()
    const snap = await takeSnapshot(root)
    write(root, 'src/App.tsx', 'export function App() {\n  return <main className="p-6">Hi</main>\n}\n')
    write(root, 'src/Card.tsx', 'export const Card = () => <div />\n')
    rmSync(path.join(root, 'src/index.css'))
    const changes = await changesSince(snap)
    expect(changes.map(c => [c.file, c.kind])).toEqual([['src/App.tsx', 'modified'], ['src/Card.tsx', 'added'], ['src/index.css', 'deleted']])
    const app = changes[0]!
    expect(app.added).toBe(1)
    expect(app.removed).toBe(1)
    expect(app.diff).toContain('+  return <main className="p-6">Hi</main>')
    expect(changes[2]!.afterHash).toBeUndefined()
  })

  test('Skip puts back files still as the turn left them, and leaves ones edited since', async () => {
    const root = project()
    const snap = await takeSnapshot(root)
    write(root, 'src/App.tsx', 'turn version\n')
    write(root, 'src/New.tsx', 'added by the turn\n')
    write(root, 'package.json', '{"name":"turned"}\n')
    const changes = await changesSince(snap)
    write(root, 'package.json', '{"name":"edited after"}\n')
    const result = await restoreChanges(snap, changes)
    expect(result.restored.sort()).toEqual(['src/App.tsx', 'src/New.tsx'])
    expect(result.leftAsIs).toEqual(['package.json'])
    expect(readFileSync(path.join(root, 'src/App.tsx'), 'utf8')).toContain('className="p-4"')
    expect(existsSync(path.join(root, 'src/New.tsx'))).toBe(false)
    expect(readFileSync(path.join(root, 'package.json'), 'utf8')).toContain('edited after')
  })

  test('diffFiles of identical sets is empty', () => {
    expect(diffFiles({ a: 'x' }, { a: 'x' })).toEqual([])
  })
})

describe('checks', () => {
  test('parse fails a changed file that no longer parses, with its line', () => {
    const after = { 'src/A.tsx': 'export const A = () => <div>\n' }
    const result = checkParse(after, diffFiles({ 'src/A.tsx': 'export const A = () => <div />\n' }, after))
    expect(result.status).toBe('fail')
    expect(result.problems[0]!.file).toBe('src/A.tsx')
  })

  test('parse is skipped when only stylesheets changed', () => {
    expect(checkParse({ 'a.css': 'x' }, diffFiles({ 'a.css': 'y' }, { 'a.css': 'x' })).status).toBe('skipped')
  })

  test('names finds icon-only buttons and links, images without alt, unnamed dialogs and fields', () => {
    const source = `export const A = () => (
  <div>
    <button><XIcon /></button>
    <button aria-label="Close"><XIcon /></button>
    <button>Save</button>
    <a href="/"><svg /></a>
    <img src="a.png" />
    <img src="b.png" alt="" />
    <div role="dialog"><h2>Hi</h2></div>
    <input type="text" />
    <label>Name <input type="text" /></label>
    <input type="hidden" />
    <Button size="icon"><Glyph name="x" /></Button>
    <button {...props} />
    <button>{label}</button>
  </div>
)
`
    const messages = nameIssues(source, 'A.tsx').map(i => i.message)
    expect(messages).toHaveLength(6)
    expect(messages.filter(m => m.startsWith('A button')).length).toBe(1)
    expect(messages.filter(m => m.startsWith('A link')).length).toBe(1)
    expect(messages.filter(m => m.startsWith('An image')).length).toBe(1)
    expect(messages.filter(m => m.startsWith('A dialog')).length).toBe(1)
    expect(messages.filter(m => m.startsWith('A form field')).length).toBe(1)
    expect(messages.filter(m => m.startsWith('An icon-sized Button')).length).toBe(1)
  })

  test('names only blames the turn for problems it added', () => {
    const before = { 'A.tsx': 'export const A = () => <div><img src="a.png" /></div>\n' }
    const after = { 'A.tsx': 'export const A = () => <div><img src="a.png" /><button><XIcon /></button></div>\n' }
    const result = checkNames(before, after, diffFiles(before, after))
    expect(result.status).toBe('fail')
    expect(result.problems.map(p => p.message)).toEqual(['A button with only an icon in it needs aria-label'])
  })

  test("tsc output becomes problems in the turn's files only", () => {
    const root = '/p'
    const output = [
      'src/App.tsx(3,7): error TS2322: Type "string" is not assignable to type "number".',
      'src/Other.tsx(1,1): error TS2304: Cannot find name "x".',
      'Found 2 errors.',
    ].join('\n')
    expect(parseTscOutput(output, root, new Set(['src/App.tsx']))).toEqual([
      { file: 'src/App.tsx', line: 3, message: 'TS2322: Type "string" is not assignable to type "number".' },
    ])
  })
})

describe('the edit model', () => {
  const source = `const styles = { card: "rounded-lg p-4 bg-white" }\n\nexport function Card() {\n  return <div className={styles.card}>Hi</div>\n}\n`
  const op = { op: 'setClasses' as const, id: 'r0', add: ['p-6'], remove: ['p-4'] }

  test('a reply that changes exactly the classes asked for is applied', () => {
    const result = applyModelEdit(source, 'Card.tsx', op, { search: '"rounded-lg p-4 bg-white"', replace: '"rounded-lg p-6 bg-white"' })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.source).toContain('card: "rounded-lg p-6 bg-white"')
  })

  test('a reply that changes anything else is refused', () => {
    const result = applyModelEdit(source, 'Card.tsx', op, { search: '"rounded-lg p-4 bg-white"', replace: '"rounded-xl p-6 bg-white"' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.message).toContain('+rounded-xl')
  })

  test('a class the added one replaces may go, even when the layer listed none (they are computed)', () => {
    const add = { op: 'setClasses' as const, id: 'r0', add: ['p-6'] }
    expect(applyModelEdit(source, 'Card.tsx', add, { search: '"rounded-lg p-4 bg-white"', replace: '"rounded-lg p-6 bg-white"' }).ok).toBe(true)
    expect(applyModelEdit(source, 'Card.tsx', add, { search: '"rounded-lg p-4 bg-white"', replace: '"p-6 bg-white"' }).ok).toBe(false)
  })

  test('a search that matches twice, or not at all, is refused', () => {
    const twice = `${source}const other = "p-4"\nconst again = "p-4"\n`
    expect(applyModelEdit(twice, 'Card.tsx', op, { search: '"p-4"', replace: '"p-6"' }).ok).toBe(false)
    expect(applyModelEdit(source, 'Card.tsx', op, { search: 'not there', replace: 'x' }).ok).toBe(false)
  })

  test('a reply that leaves the file unparseable is refused', () => {
    const result = applyModelEdit(source, 'Card.tsx', op, { search: '"rounded-lg p-4 bg-white" }', replace: '"rounded-lg p-6 bg-white"' })
    expect(result.ok).toBe(false)
  })

  test('declining comes back as its reason', () => {
    const result = applyModelEdit(source, 'Card.tsx', op, { cannot: 'The classes come from another file' })
    expect(result).toEqual({ ok: false, message: 'The classes come from another file' })
  })

  test('replies are read with or without a code fence, and junk is null', () => {
    expect(parseEditReply('```json\n{"search": "a", "replace": "b"}\n```')).toEqual({ search: 'a', replace: 'b' })
    expect(parseEditReply('{"cannot": "no"}')).toEqual({ cannot: 'no' })
    expect(parseEditReply('sure thing')).toBeNull()
    expect(parseEditReply(null)).toBeNull()
  })

  test('the prompt names the element, the change and numbers the lines', () => {
    const node = parseJsx(source, 'Card.tsx').roots[0]!
    const prompt = buildEditPrompt('Card.tsx', source, node, op, 'className is a runtime expression')
    expect(prompt).toContain('Element: <div> starting on line 4')
    expect(prompt).toContain('Remove these classes from it: p-4')
    expect(prompt).toContain('Add these classes to it: p-6')
    expect(prompt).toContain('    4    return <div className={styles.card}>Hi</div>')
  })
})

describe('the ask', () => {
  const scan = {
    name: 'demo', framework: 'react' as const, tooling: ['vite'], styling: 'tailwind-v4' as const,
    libraries: ['@radix-ui/react-dialog'], components: [{ pattern: 'dialog' as const, file: 'src/ui/dialog.tsx', name: 'Dialog', because: 'x' }],
  }

  test('what I typed comes first, then the scope, the project and the rules', () => {
    const source = 'export const A = () => <main className="p-4">Hi</main>\n'
    const node = parseJsx(source, 'src/A.tsx').roots[0]!
    const message = buildAskMessage('  Make it roomier  ', {
      scope: { kind: 'layer', file: 'src/A.tsx', layerId: node.id },
      scan: scan as never,
      theme: { color: ['ink', 'paper'] },
      layer: { node, source },
    })
    expect(message.startsWith('Make it roomier\n')).toBe(true)
    expect(message).toContain('one layer in `src/A.tsx`, the <main> on line 1')
    expect(message).toContain('<main className="p-4">Hi</main>')
    expect(message).toContain('Its own components: Dialog (src/ui/dialog.tsx)')
    expect(message).toContain('color: ink, paper')
    expect(message).toContain('Never rewrite a whole file.')
  })

  test('page and project scopes say so', () => {
    expect(buildAskMessage('x', { scope: { kind: 'page', file: 'src/A.tsx' }, scan: scan as never })).toContain('the page in `src/A.tsx`')
    expect(buildAskMessage('x', { scope: { kind: 'project' }, scan: scan as never })).toContain('about the whole project')
  })
})

describe('turns', () => {
  function turn(projectId: string, createdAt: number, status: WorkbenchTurn['status'] = 'kept'): WorkbenchTurn {
    return { id: newTurnId(), projectId, sessionId: 's', scope: { kind: 'project' }, text: 't', connection: 'c', createdAt, status, changes: [], checks: [] }
  }

  test('a turn and its snapshot are stored, updated and read back', async () => {
    const root = project()
    const store = new TurnStore(tempDir('wb-turns-'))
    const created = await store.create(turn('p1', 1, 'running'), await takeSnapshot(root))
    await store.update(created.id, t => ({ ...t, status: 'ready' }))
    expect((await store.get(created.id))?.status).toBe('ready')
    expect((await store.snapshot(created.id)).files['src/App.tsx']).toContain('<main')
    await store.dropSnapshot(created.id)
    await expect(store.snapshot(created.id)).rejects.toThrow()
  })

  test('old finished turns are pruned, open ones never are', async () => {
    const root = project()
    const snap = await takeSnapshot(root)
    const store = new TurnStore(tempDir('wb-turns-'))
    const open = await store.create(turn('p1', 0, 'ready'), snap)
    for (let i = 1; i <= MAX_TURNS_PER_PROJECT + 2; i++) await store.create(turn('p1', i, 'skipped'), snap)
    const left = await store.forProject('p1')
    expect(left.length).toBe(MAX_TURNS_PER_PROJECT + 1)
    expect(left.some(t => t.id === open.id)).toBe(true)
  })

  test('kept turns stay as history past the pruning limit', async () => {
    const snap = await takeSnapshot(project())
    const store = new TurnStore(tempDir('wb-turns-'))
    for (let i = 1; i <= MAX_TURNS_PER_PROJECT + 3; i++) await store.create(turn('p1', i, 'kept'), snap)
    expect((await store.forProject('p1')).length).toBe(MAX_TURNS_PER_PROJECT + 3)
  })

  test('unknown ids are refused, not read from elsewhere', async () => {
    const store = new TurnStore(tempDir('wb-turns-'))
    expect(await store.get('../../etc')).toBeNull()
  })
})

describe('writeSource', () => {
  test('refuses a file that changed since the canvas read it', async () => {
    const root = project()
    await expect(writeSource(root, 'src/App.tsx', 'stale', s => s)).rejects.toThrow('changed on disk')
  })
})

describe('history', () => {
  const before = 'export function Page() {\n  return (\n    <main className="p-4">\n      <h1 className="text-xl">Hello</h1>\n      <p>Body</p>\n    </main>\n  )\n}\n'
  const after = before.replace('<h1 className="text-xl">', '<h1 className="text-4xl font-bold">')

  function keptTurn(anchors: WorkbenchTurn['anchors']): WorkbenchTurn {
    return { id: newTurnId(), projectId: 'p', sessionId: 's', scope: { kind: 'project' }, text: 'Bigger title', connection: 'c', createdAt: 1, status: 'kept', changes: [], checks: [], anchors }
  }

  test("a turn is anchored to the layers whose opening line it changed", () => {
    const anchors = anchorsFor({ 'src/Page.tsx': before }, { 'src/Page.tsx': after }, diffFiles({ 'src/Page.tsx': before }, { 'src/Page.tsx': after }))
    expect(anchors.map(a => [a.file, a.tag])).toEqual([['src/Page.tsx', 'h1']])
  })

  test('the anchor follows its layer when the file moves around it, and is orphaned when it goes', () => {
    const anchors = anchorsFor({ 'src/Page.tsx': before }, { 'src/Page.tsx': after }, diffFiles({ 'src/Page.tsx': before }, { 'src/Page.tsx': after }))
    const turn = keptTurn(anchors)
    const moved = after.replace('<main className="p-4">', '<main className="p-4">\n      <nav>Top</nav>')
    const [found] = resolveFileAnchors([turn], 'src/Page.tsx', moved)
    expect(found!.state === 'exact' || found!.state === 'moved').toBe(true)
    const h1 = parseJsx(moved, 'src/Page.tsx').roots[0]!.children.find(c => c.tag === 'h1')!
    expect(found!.nodeId).toBe(h1.id)
    const gone = after.replace(/\s*<h1[^]*?<\/h1>/, '')
    expect(resolveFileAnchors([turn], 'src/Page.tsx', gone)[0]!.state).toBe('orphaned')
  })

  test('an anchor attached by hand resolves to the layer I picked, marked manual', () => {
    const p = parseJsx(after, 'src/Page.tsx').roots[0]!.children.find(c => c.tag === 'p')!
    const turn = keptTurn([manualAnchor(after, 'src/Page.tsx', p.id)])
    expect(resolveFileAnchors([turn], 'src/Page.tsx', after)[0]).toMatchObject({ state: 'manual', nodeId: p.id })
  })

  test('revert puts back a file the turn left, undoes its lines under later edits, and leaves a clash alone', async () => {
    const root = tempDir('wb-revert-')
    write(root, 'a.tsx', after)
    write(root, 'b.tsx', after.replace('Body', 'Body edited later'))
    write(root, 'c.tsx', after.replace('text-4xl font-bold', 'text-5xl'))
    write(root, 'new.tsx', 'export const N = 1\n')
    const result = await revertFiles(root, {
      before: { 'a.tsx': before, 'b.tsx': before, 'c.tsx': before },
      after: { 'a.tsx': after, 'b.tsx': after, 'c.tsx': after, 'new.tsx': 'export const N = 1\n' },
    })
    expect(result.reverted.sort()).toEqual(['a.tsx', 'b.tsx', 'new.tsx'])
    expect(result.conflicts).toEqual(['c.tsx'])
    expect(readFileSync(path.join(root, 'a.tsx'), 'utf8')).toBe(before)
    expect(readFileSync(path.join(root, 'b.tsx'), 'utf8')).toBe(before.replace('Body', 'Body edited later'))
    expect(readFileSync(path.join(root, 'c.tsx'), 'utf8')).toContain('text-5xl')
    expect(existsSync(path.join(root, 'new.tsx'))).toBe(false)
  })
})
