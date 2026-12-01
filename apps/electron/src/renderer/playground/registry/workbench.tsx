/**
 * Workbench in the playground: the real Home and project view on the demo project
 * (packages/workbench/demo/fieldnote), with `window.electronAPI`'s workbench calls answered from a
 * fixture the code bridge generated (workbench-fixture.generated.ts). The canvas frames are the
 * real renderer's output with the project's compiled Tailwind, so what shows here is what the app
 * shows. Writes are simulated: they wait a moment and report one line changed.
 */

import * as React from 'react'
import type { ComponentEntry } from './types'
import { ActionRegistryProvider } from '@/actions/registry'
import { WorkbenchPage } from '@/components/workbench/WorkbenchPage'
import type { WorkbenchNavigationState } from '../../../shared/types'
import type { PatchOp, WorkbenchWriteResult } from '@craft-agent/workbench/canvas'
import { DOCUMENTS, PROJECT } from './workbench-fixture.generated'

function installMocks(missing: boolean) {
  const api = window.electronAPI as unknown as Record<string, unknown>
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
  api.writeWorkbenchEdits = async (_id: string, file: string, version: string, ops: PatchOp[]): Promise<WorkbenchWriteResult> => {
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
    const next = { ...doc, roots, version: `${version}+`, frames: doc.frames.map(f => ({ ...f, body: body(f.body) })) }
    DOCUMENTS[file] = next
    return { ok: true, document: next, linesChanged: ops.length }
  }
}

function WorkbenchDemo({ view = 'canvas', missing = true }: { view?: string; missing?: boolean }) {
  installMocks(missing)
  const id = PROJECT.record.id
  const navState: WorkbenchNavigationState = view === 'home'
    ? { navigator: 'workbench', details: null }
    : view === 'found'
      ? { navigator: 'workbench', details: { type: 'project', projectId: id } }
      : { navigator: 'workbench', details: { type: 'project', projectId: id, file: view === 'card' ? 'src/components/CollectionCard.tsx' : 'src/pages/Landing.tsx' } }
  return (
    <ActionRegistryProvider>
      <div key={`${view}-${missing}`} data-workbench-demo="" className="flex h-[820px] w-[1440px] shrink-0 overflow-hidden rounded-xl bg-paper shadow-elev-1">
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
    ],
    variants: [
      { name: 'Canvas', props: {} },
      { name: 'Home', props: { view: 'home' } },
      { name: 'What I found', props: { view: 'found' } },
      { name: 'One component', props: { view: 'card' } },
    ],
  },
]
