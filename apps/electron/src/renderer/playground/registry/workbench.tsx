/**
 * Workbench in the playground: the real Home and project view on the demo project
 * (packages/workbench/demo/fieldnote), with `window.electronAPI`'s workbench calls answered from a
 * fixture the code bridge generated (workbench-fixture.generated.ts). The canvas frames are the
 * real renderer's output with the project's own CSS (plain CSS and CSS modules), so what shows here is what the app
 * shows. Writes are simulated: they wait a moment and report one line changed.
 */

import * as React from 'react'
import type { ComponentEntry } from './types'
import { ActionRegistryProvider } from '@/actions/registry'
import { WorkbenchPage } from '@/components/workbench/WorkbenchPage'
import type { WorkbenchNavigationState } from '../../../shared/types'
import type { AskScope, WorkbenchOp, WorkbenchTurn, WorkbenchWriteResult } from '@craft-agent/workbench/canvas'
import { DOCUMENTS, PROJECT } from './workbench-fixture.generated'

/** A turn the agent finished: two files changed, one check with a problem it introduced */
function readyTurn(id: string, scope: AskScope, text: string): WorkbenchTurn {
  return {
    id, projectId: PROJECT.record.id, sessionId: 'playground-session', scope, text, connection: 'qwen-agent',
    createdAt: Date.now(), status: 'ready',
    changes: [
      {
        file: 'src/pages/Landing.tsx', kind: 'modified', added: 2, removed: 2, afterHash: 'x',
        diff: '@@ -12,7 +12,7 @@\n   return (\n-    <header className="flex items-center justify-between px-6 py-4">\n+    <header className="sticky top-0 z-10 flex items-center justify-between bg-paper/90 px-6 py-4 backdrop-blur">\n       <Logo />\n-      <nav className="flex gap-4">\n+      <nav aria-label="Main" className="flex gap-4">\n',
      },
      {
        file: 'src/components/MenuButton.tsx', kind: 'added', added: 5, removed: 0, afterHash: 'y',
        diff: '@@ -0,0 +1,5 @@\n+export function MenuButton() {\n+  return (\n+    <button className="rounded-md p-2"><MenuIcon /></button>\n+  )\n+}\n',
      },
    ],
    checks: [
      { id: 'parse', status: 'pass', problems: [] },
      { id: 'names', status: 'fail', problems: [{ file: 'src/components/MenuButton.tsx', line: 3, message: 'A button with only an icon in it needs aria-label' }] },
      { id: 'types', status: 'skipped', note: "TypeScript isn't installed in the project", problems: [] },
    ],
  }
}

function installMocks(missing: boolean, turn: 'none' | 'running' | 'ready') {
  const api = window.electronAPI as unknown as Record<string, unknown>
  const turns = new Map<string, WorkbenchTurn>()
  const scope: AskScope = { kind: 'page', file: 'src/pages/Landing.tsx' }
  if (turn === 'ready') turns.set('t-ready', readyTurn('t-ready', scope, 'Make the header sticky and give the nav a name'))
  // History: two kept turns and one reverted, the first tied to the hero heading and one lost layer
  const kept = (id: string, text: string, at: number, status: WorkbenchTurn['status'] = 'kept'): WorkbenchTurn =>
    ({ ...readyTurn(id, scope, text), status, createdAt: at, keptAt: at, checks: [] })
  turns.set('h1', kept('h1', 'Make the hero headline larger on desktop', Date.now() - 3_600_000))
  turns.set('h2', kept('h2', 'Give the card grid more air', Date.now() - 86_400_000))
  turns.set('h3', kept('h3', 'Try a darker footer', Date.now() - 2 * 86_400_000, 'reverted'))
  api.getWorkbenchFileHistory = async () => [
    { turnId: 'h1', index: 0, state: 'exact', nodeId: 'r0.1.0', tag: 'h1', text: 'Spot good design' },
    { turnId: 'h2', index: 0, state: 'orphaned', nodeId: null, tag: 'ul', text: '' },
  ]
  api.revertWorkbenchTurn = async (id: string) => { const t = { ...turns.get(id)!, status: 'reverted' as const, restored: turns.get(id)!.changes.map(c => c.file), conflicts: [] }; turns.set(id, t); return t }
  api.reattachWorkbenchAnchor = async (id: string) => turns.get(id) ?? null
  api.initWorkbenchJj = async () => ({ jj: true })
  api.findWorkbenchComponent = async (_id: string, name: string) =>
    name === 'CollectionCard' ? { name, file: 'src/components/CollectionCard.tsx', line: 3, rootId: 'r0' } : null
  if (turn === 'running') turns.set('t-run', { ...readyTurn('t-run', scope, 'Make the header sticky'), status: 'running', changes: [], checks: [] })
  let polls = 0
  // The browser round trip and New project need a real project folder: here they say so
  api.getWorkbenchBrowserStatus = async () => ({ url: null })
  api.openWorkbenchBrowser = async () => { throw new Error('The playground has no dev server to open') }
  api.stopWorkbenchBrowser = async () => false
  api.startWorkbenchPick = async () => {}
  api.readWorkbenchPick = async () => ({ status: 'none' as const })
  api.stopWorkbenchPick = async () => {}
  api.newWorkbenchProject = async () => { throw new Error('The playground can\'t write a project folder') }
  api.installWorkbenchDependencies = async () => ({ ok: true, tool: 'bun', output: '' })
  api.getWorkbenchModels = async () => ({ edit: { picked: null, effective: 'gemma-dev' }, agent: { picked: 'qwen-agent', effective: 'qwen-agent' } })
  api.listWorkbenchTurns = async () => [...turns.values()]
  api.askWorkbench = async (_id: string, s: AskScope, text: string) => {
    const running: WorkbenchTurn = { ...readyTurn(`t-${Date.now()}`, s, text), status: 'running', changes: [], checks: [] }
    turns.set(running.id, running)
    polls = 0
    return { ok: true, turn: running }
  }
  // A running turn becomes ready after a few checks, like a short chat turn
  api.getWorkbenchTurn = async (id: string) => {
    const t = turns.get(id)
    if (t && t.status === 'running' && ++polls >= 3) turns.set(id, { ...readyTurn(id, t.scope, t.text) })
    return turns.get(id) ?? null
  }
  api.keepWorkbenchTurn = async (id: string) => { const t = { ...turns.get(id)!, status: 'kept' as const }; turns.set(id, t); return t }
  api.skipWorkbenchTurn = async (id: string) => { const t = turns.get(id)!; const next = { ...t, status: 'skipped' as const, restored: t.changes.map(c => c.file), leftAsIs: [] }; turns.set(id, next); return next }
  const other = { ...PROJECT.record, id: 'aaaaaaaaaaaaaaaa', name: 'orbit-landing', root: '~/code/orbit-landing', openedAt: PROJECT.record.openedAt - 86_400_000, summary: { framework: 'react', styling: 'tailwind-v4', files: 31, jj: true } }
  const gone = { ...PROJECT.record, id: 'bbbbbbbbbbbbbbbb', name: 'recipe-box', root: '~/old/recipe-box', openedAt: PROJECT.record.openedAt - 9 * 86_400_000, summary: { framework: 'react', styling: 'css', files: 8, jj: false } }
  api.listWorkbenchProjects = async () => [
    { ...PROJECT.record, missing: false },
    { ...other, missing: false },
    ...(missing ? [{ ...gone, missing: true }] : []),
  ]
  api.getWorkbenchProject = async () => PROJECT
  api.openWorkbenchFolder = async () => PROJECT
  api.removeWorkbenchProject = async () => {}
  api.openFolderDialog = async () => null
  api.openWorkbenchFile = async (_id: string, file: string) => {
    const doc = DOCUMENTS[file]
    if (!doc) throw new Error(`${file} isn't in the playground fixture`)
    return doc
  }
  api.writeWorkbenchEdits = async (_id: string, file: string, version: string, ops: WorkbenchOp[]): Promise<WorkbenchWriteResult> => {
    await new Promise(r => setTimeout(r, 700))
    const doc = DOCUMENTS[file]!
    // Apply class changes to the fixture so the canvas keeps what was "written"
    const apply = (nodes: typeof doc.roots): typeof doc.roots => nodes.map(n => {
      const op = ops.find(o => o.op === 'setClasses' && o.id === n.id)
      const classes = op && op.op === 'setClasses' ? [...n.classes.filter(c => !(op.remove ?? []).includes(c)), ...op.add] : n.classes
      return { ...n, classes, children: apply(n.children) }
    })
    const roots = apply(doc.roots)
    const body = (html: string) => ops.reduce((out, o) => {
      if (o.op !== 'setClasses') return out
      const node = (function find(ns: typeof roots): (typeof roots)[number] | undefined {
        for (const n of ns) { if (n.id === o.id) return n; const f = find(n.children); if (f) return f }
        return undefined
      })(roots)
      return node ? out.replace(new RegExp(`(data-wb-id="${o.id.replace(/\./g, '\\.')}" class=")[^"]*"`), `$1${node.classes.join(' ')}"`) : out
    }, html)
    // Plain CSS declarations: the layer's rule takes the value, and the frame gets a rule that shows it
    const nodeStyles = { ...doc.nodeStyles }
    let css = doc.css
    for (const o of ops) {
      if (o.op !== 'setDeclaration') continue
      const state = nodeStyles[o.id]
      if (!state?.target) continue
      const declarations = { ...state.declarations }
      if (o.value) declarations[o.property] = o.value
      else delete declarations[o.property]
      nodeStyles[o.id] = { ...state, target: { ...state.target, exists: true }, declarations }
      if (o.value) css += `\n[data-wb-id="${o.id}"] { ${o.property}: ${o.value}; }`
    }
    const next = { ...doc, roots, css, nodeStyles, version: `${version}+`, frames: doc.frames.map(f => ({ ...f, body: body(f.body) })) }
    DOCUMENTS[file] = next
    return { ok: true, document: next, linesChanged: ops.length }
  }
}

function WorkbenchDemo({ view = 'canvas', missing = true, turn = 'none' }: { view?: string; missing?: boolean; turn?: 'none' | 'running' | 'ready' }) {
  installMocks(missing, turn)
  const id = PROJECT.record.id
  const navState: WorkbenchNavigationState = view === 'home'
    ? { navigator: 'workbench', details: null }
    : view === 'found'
      ? { navigator: 'workbench', details: { type: 'project', projectId: id } }
      : { navigator: 'workbench', details: { type: 'project', projectId: id, file: view === 'card' ? 'src/components/CollectionCard.tsx' : 'src/pages/Landing.tsx' } }
  return (
    <ActionRegistryProvider>
      <div key={`${view}-${missing}-${turn}`} data-workbench-demo="" className="flex h-[820px] w-[1440px] shrink-0 overflow-hidden rounded-xl bg-paper shadow-elev-1">
        <div className="min-w-0 flex-1">
          <WorkbenchPage navState={navState} />
        </div>
      </div>
    </ActionRegistryProvider>
  )
}

export const workbenchComponents: ComponentEntry[] = [
  {
    id: 'workbench-view',
    name: 'Workbench',
    category: 'Workbench',
    description: 'Workbench: Home, what it found in a folder, and a file on the canvas with layers, the inspector and the edit queue',
    component: WorkbenchDemo,
    layout: 'top',
    previewOverflow: 'visible',
    props: [
      { name: 'view', control: { type: 'select', options: [
        { label: 'Home', value: 'home' }, { label: 'What I found', value: 'found' },
        { label: 'Canvas: landing page', value: 'canvas' }, { label: 'Canvas: one component', value: 'card' },
      ] }, defaultValue: 'canvas' },
      { name: 'missing', description: 'A recent project whose folder is gone', control: { type: 'boolean' }, defaultValue: true },
      { name: 'turn', description: 'An ask-bar turn for the project', control: { type: 'select', options: [
        { label: 'None', value: 'none' }, { label: 'Running', value: 'running' }, { label: 'Ready to keep or skip', value: 'ready' },
      ] }, defaultValue: 'none' },
    ],
    variants: [
      { name: 'Canvas', props: {} },
      { name: 'Home', props: { view: 'home' } },
      { name: 'What I found', props: { view: 'found' } },
      { name: 'One component', props: { view: 'card' } },
      { name: 'Proposal', props: { turn: 'ready' } },
    ],
  },
]
