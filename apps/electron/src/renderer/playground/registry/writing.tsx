/**
 * Newt's writing column in the playground: the real WritingSurface (editor, header, format bar)
 * on local text, so it can be seen and tried without a writing library.
 */

import * as React from 'react'
import type { ComponentEntry } from './types'
import { WritingSurface } from '@/components/writing/WritingPage'

const SAMPLE = `# A lighter Today

Writing is the part of the app I use every day, and it's the part the Bench plan designed most carefully. So Newt becomes a writing app with one model and a launcher to get to it.

## What stays

- **The launcher.** Hotkey, modes and prompt actions.
- **Settings**, with a new _Model_ tab.
- The editor, which becomes the main window.

> The AI proposes, I dispose.

Select some text to see the format bar, or press \`⇧⌘F\` for Focus.
`

function WritingSurfaceDemo({ conflict = false, focus = false, starred = false }: { conflict?: boolean; focus?: boolean; starred?: boolean }) {
  const [text, setText] = React.useState(SAMPLE)
  const [star, setStar] = React.useState(starred)
  const [inConflict, setInConflict] = React.useState(conflict)
  React.useEffect(() => setInConflict(conflict), [conflict])
  return (
    <div className="h-[640px] w-full overflow-hidden rounded-xl bg-paper shadow-elev-1">
      <WritingSurface
        key={String(focus)}
        docKey="playground"
        title="A lighter Today"
        text={text}
        onChange={setText}
        status="Saved 11:00 AM"
        starred={star}
        onToggleStar={() => setStar(s => !s)}
        conflict={inConflict ? { onKeepMine: () => setInConflict(false), onUseTheirs: () => setInConflict(false) } : null}
        defaultFocusMode={focus}
      />
    </div>
  )
}

export const writingComponents: ComponentEntry[] = [
  {
    id: 'writing-surface',
    name: 'Writing column',
    category: 'Writing',
    description: "Newt's writing column: the Markdown file as typed, marks visible, with the floating format bar over a selection",
    component: WritingSurfaceDemo,
    layout: 'top',
    props: [
      { name: 'conflict', description: 'A save found the file changed on disk', control: { type: 'boolean' }, defaultValue: false },
      { name: 'focus', description: 'Start in Focus mode', control: { type: 'boolean' }, defaultValue: false },
      { name: 'starred', control: { type: 'boolean' }, defaultValue: false },
    ],
    variants: [
      { name: 'Default', props: {} },
      { name: 'Focus mode', props: { focus: true } },
      { name: 'Changed on disk', props: { conflict: true } },
    ],
  },
]
