/**
 * Quick Ask's launcher results in the playground (docs/lookout/plan.md, phase 1), with a field that
 * drives them the way the panel does: arrows move, Return "runs" (here it says what it would do).
 */

import * as React from 'react'
import type { LauncherItem } from '@smith/shared/launcher'
import { LauncherResults, optionId } from '@/quick-ask/LauncherResults'
import type { ComponentEntry } from './types'

const ITEMS: LauncherItem[] = [
  { id: 'calc', kind: 'calculator', title: '51.96', subtitle: '48 × 1.0825', icon: 'calculator', score: 1000, spokenKind: 'Calculator result', actions: [{ id: 'copy', title: 'Copy 51.96' }, { id: 'copy-line', title: 'Copy the whole line' }] },
  { id: 'app:notes', kind: 'applications', title: 'Notes', subtitle: '/System/Applications', icon: 'app', score: 90, spokenKind: 'Application', actions: [{ id: 'open', title: 'Open' }, { id: 'reveal', title: 'Show in Finder' }] },
  { id: 'app:noted', kind: 'applications', title: 'Notion', subtitle: '/Applications', icon: 'app', score: 80, spokenKind: 'Application', actions: [{ id: 'open', title: 'Open' }, { id: 'reveal', title: 'Show in Finder' }] },
  { id: 'project:felucca', kind: 'projects', title: 'felucca', subtitle: '~/projects/felucca', icon: 'project', score: 70, spokenKind: 'Project', actions: [{ id: 'reveal', title: 'Open in Finder' }, { id: 'terminal', title: 'Open in Ghostty' }] },
  { id: 'file:brief', kind: 'files', title: 'Notes on the brief.md', subtitle: '~/Documents/Felucca', icon: 'file', score: 60, spokenKind: 'File', actions: [{ id: 'open', title: 'Open' }, { id: 'reveal', title: 'Show in Finder' }] },
  { id: 'system:dark', kind: 'system', title: 'Turn Dark Mode On or Off', icon: 'moon', score: 50, spokenKind: 'Command', actions: [{ id: 'run', title: 'Turn Dark Mode On or Off' }] },
]

function LauncherDemo({ start = 0 }: { start?: number }) {
  const id = React.useId()
  const [picked, setPicked] = React.useState(start)
  const [said, setSaid] = React.useState('')
  return (
    <div className="w-[400px] overflow-hidden rounded-xl border border-subtle bg-background shadow-middle">
      <LauncherResults id={id} items={ITEMS} selected={picked} onHover={setPicked} onPick={i => setSaid(`Would run: ${ITEMS[i]!.actions[0]!.title}`)} />
      <p className="px-card-pad pb-1 text-caption text-tertiary">{said || 'Return runs the picked result · Down arrow to pick'}</p>
      <div className="border-t border-subtle px-card-pad py-2">
        <input
          aria-label="Ask, or find an app, file or project"
          role="combobox"
          aria-expanded
          aria-controls={id}
          aria-activedescendant={picked >= 0 ? optionId(id, picked) : undefined}
          defaultValue="no"
          className="h-control w-full rounded-md bg-sunken px-2.5 text-label outline-none"
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setPicked(i => Math.min(ITEMS.length - 1, i + 1)) }
            if (e.key === 'ArrowUp') { e.preventDefault(); setPicked(i => Math.max(-1, i - 1)) }
            if (e.key === 'Enter' && picked >= 0) setSaid(`Would run: ${ITEMS[picked]!.actions[0]!.title}`)
          }}
        />
      </div>
    </div>
  )
}

export const quickAskLauncherComponents: ComponentEntry[] = [
  {
    id: 'quick-ask-launcher',
    name: 'Quick Ask · Launcher results',
    category: 'Quick Ask',
    description: 'The launcher in Quick Ask: the top hit, then results grouped by kind, in a listbox the field drives (arrows, Return).',
    component: LauncherDemo,
    layout: 'centered',
    previewOverflow: 'visible',
    props: [{ name: 'start', description: 'Which result starts picked (-1 for none)', control: { type: 'number' }, defaultValue: 0 }],
  },
]
