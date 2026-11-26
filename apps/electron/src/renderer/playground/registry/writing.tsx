/**
 * The writing column in the playground: the real WritingSurface (editor, header, format bar)
 * on local text, so it can be seen and tried without a writing library.
 */

import * as React from 'react'
import type { ComponentEntry } from './types'
import { WritingSurface } from '@/components/writing/WritingPage'
import { WritingCalendar } from '@/components/writing/WritingCalendar'
import { DailyPromptCard } from '@/components/writing/DailyPromptCard'
import type { DailyPromptResult } from '@craft-agent/shared/writing/types'
import { DEFAULT_STYLE_NOTE, type MarginSidecar } from '@craft-agent/shared/writing/sidecar-types'
import type { MarginTurnRequest, MarginTurnResult } from '@craft-agent/shared/writing/margin'
import WritingSettingsPage from '@/pages/settings/WritingSettingsPage'

const SAMPLE = `# A lighter Today

Writing is the part of the app I use every day, and it's the part the Bench plan designed most carefully. So the app becomes a writing app with one model and a launcher to get to it.

## What stays

- **The launcher.** Hotkey, modes and prompt actions.
- **Settings**, with a new _Model_ tab.
- The editor, which becomes the main window.

> The AI proposes, I dispose.

Select some text to see the format bar, press Shift-Command-F for Focus, or type @ to link a day or a draft.
`

// The Margin in the playground: storage in memory, and a stand-in for the model that answers a
// question with words and a request with a proposal
const playgroundSidecars = new Map<string, { sidecar: MarginSidecar; hash: string }>()
const playgroundMargin = {
  path: 'Essays/A lighter Today.md',
  load: async (id: string) => playgroundSidecars.get(id) ?? { sidecar: { version: 1 as const, threads: [], proposals: [] }, hash: null },
  save: async (id: string, sidecar: MarginSidecar) => {
    const hash = String(Date.now())
    playgroundSidecars.set(id, { sidecar, hash })
    return { ok: true as const, hash }
  },
  runTurn: async (req: MarginTurnRequest): Promise<MarginTurnResult> => {
    await new Promise(r => setTimeout(r, 900))
    const last = req.messages[req.messages.length - 1]?.text ?? ''
    if (last.trim().endsWith('?')) {
      return { ok: true, action: 'reply', model: 'qwen3-8b', text: 'A mark is enough if VoiceOver reads the words with it, so the day says "wrote 812 words" as well.' }
    }
    const first = req.passage.text.split(/(?<=[.!?])\s+/)[0] ?? req.passage.text
    return { ok: true, action: 'propose', model: 'qwen3-8b', text: first, note: 'Kept the first sentence and cut the rest.' }
  },
}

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
        runQuickAction={async req => {
          // The playground's stand-in for the local model: a fixed, plausible rewrite after a beat
          await new Promise(r => setTimeout(r, 600))
          const canned: Record<string, string> = {
            shorten: req.text.split(/(?<=[.!?])\s+/)[0] ?? req.text,
            simplify: 'Writing is what I use most, so the app becomes a writing app.',
            fixGrammar: req.text,
            tone: 'Writing is my favourite part of the app, so the app leans into it.',
            summary: 'The app keeps the launcher and Settings and makes the editor the main window.',
            title: 'A lighter writing app',
          }
          return { ok: true, text: canned[req.action] ?? req.text, model: 'qwen3-8b' }
        }}
        margin={playgroundMargin}
        defaultStyleNote={DEFAULT_STYLE_NOTE}
        atContext={{
          docPath: 'daily/2026-11-25.md',
          drafts: [
            { path: 'Essays/A lighter Today.md', title: 'A lighter Today', modifiedAt: Date.parse('2026-11-23T10:41:00') },
            { path: 'Essays/On glass.md', title: 'On glass', modifiedAt: Date.parse('2026-11-20T16:05:00') },
            { path: 'Writing docs/View plan.md', title: 'View plan', modifiedAt: Date.parse('2026-11-25T09:12:00') },
          ],
          today: '2026-11-25',
          labels: { dates: 'Dates', drafts: 'Drafts', today: 'Today', yesterday: 'Yesterday', tomorrow: 'Tomorrow', draftDetail: e => `Draft · edited ${e}` },
        }}
      />
    </div>
  )
}

// A month of writing: some long days, some short, some none
const SAMPLE_LOG: Record<string, number> = {
  '2026-11-02': 180, '2026-11-03': 640, '2026-11-04': 95, '2026-11-06': 1210, '2026-11-09': 320,
  '2026-11-10': 12, '2026-11-12': 880, '2026-11-13': 410, '2026-11-16': 260, '2026-11-17': 730,
  '2026-11-19': 55, '2026-11-20': 990, '2026-11-23': 412, '2026-11-24': 150, '2026-11-25': 38,
}

function WritingCalendarDemo({ empty = false }: { empty?: boolean }) {
  const [day, setDay] = React.useState('2026-11-23')
  return (
    <div className="w-[300px] rounded-xl bg-background py-3 shadow-elev-1">
      <WritingCalendar selected={day} today="2026-11-25" log={empty ? {} : SAMPLE_LOG} onSelect={setDay} />
      <p className="px-3 pt-2 text-caption text-tertiary">Open: {day}</p>
    </div>
  )
}

function DailyPromptDemo({ state = 'ready' }: { state?: string }) {
  const results: Record<string, DailyPromptResult> = {
    ready: { state: 'ready', day: '2026-11-25', text: 'Something you changed your mind about this week, and why.', model: 'qwen3-8b' },
    noLocalModel: { state: 'noLocalModel', day: '2026-11-25' },
    error: { state: 'error', day: '2026-11-25', message: 'The writing model took too long to answer' },
    hidden: { state: 'hidden', day: '2026-11-25' },
  }
  return (
    <div className="w-[640px] rounded-xl bg-paper p-6 shadow-elev-1">
      <DailyPromptCard key={state} day="2026-11-25" fixed={results[state]} />
      <p className="mt-4 font-semibold text-foreground">Wednesday, November 25, 2026</p>
    </div>
  )
}

function WritingSettingsDemo({ localModels = true, onDevice = 'available' }: { localModels?: boolean; onDevice?: string }) {
  // The page reads these through electronAPI; the playground answers them from memory
  const api = window.electronAPI as unknown as Record<string, unknown>
  const state = React.useRef({ picked: null as string | null })
  const connections = [
    { slug: 'claude', name: 'Claude', providerType: 'anthropic', defaultModel: 'claude-opus-5-5' },
    ...(localModels ? [
      { slug: 'omlx', name: 'oMLX', providerType: 'pi_compat', baseUrl: 'http://127.0.0.1:8080/v1', defaultModel: 'qwen3-8b' },
      { slug: 'splash', name: 'Splash', providerType: 'pi_compat', baseUrl: 'http://localhost:11500/v1', defaultModel: 'gemma-3-12b' },
    ] : []),
  ]
  const device = onDevice === 'none' ? null : onDevice
  const effective = () => state.current.picked ?? (device === 'available' ? 'apple-on-device' : localModels ? 'omlx' : null)
  api.getWritingRoot = async () => '/Users/brian/knowledge/writing'
  api.setWritingRoot = async (path: string | null) => path ?? '/Users/brian/knowledge/writing'
  api.listLlmConnections = async () => connections
  api.getWritingStyle = async () => DEFAULT_STYLE_NOTE
  api.setWritingStyle = async (note: string) => note.trim() || DEFAULT_STYLE_NOTE
  api.getWritingConnection = async () => ({ picked: state.current.picked, effective: effective(), onDevice: device })
  api.setWritingConnection = async (slug: string | null) => { state.current.picked = slug; return { picked: slug, effective: effective(), onDevice: device } }
  return (
    <div className="h-[560px] w-[720px] overflow-hidden rounded-xl bg-background shadow-elev-1">
      <WritingSettingsPage key={`${localModels}-${onDevice}`} />
    </div>
  )
}

export const writingComponents: ComponentEntry[] = [
  {
    id: 'writing-settings',
    name: 'Writing settings',
    category: 'Writing',
    description: "Settings → Writing: the library folder and the writing model, local or on-device models only",
    component: WritingSettingsDemo,
    layout: 'top',
    props: [
      { name: 'localModels', description: 'Local models set up', control: { type: 'boolean' }, defaultValue: true },
      { name: 'onDevice', description: "Apple's on-device model", control: { type: 'select', options: [
        { label: 'Available', value: 'available' },
        { label: 'Apple Intelligence off', value: 'appleIntelligenceNotEnabled' },
        { label: 'Downloading', value: 'modelNotReady' },
        { label: 'Not a Mac', value: 'none' },
      ] }, defaultValue: 'available' },
    ],
  },
  {
    id: 'writing-daily-prompt',
    name: 'Daily prompt',
    category: 'Writing',
    description: "Today's prompt above the day's note: mark blue, framed and labelled, written by the local model and never put in the file",
    component: DailyPromptDemo,
    layout: 'top',
    props: [
      { name: 'state', control: { type: 'select', options: [{ label: 'Ready', value: 'ready' }, { label: 'No local model', value: 'noLocalModel' }, { label: 'Error', value: 'error' }, { label: 'Hidden', value: 'hidden' }] }, defaultValue: 'ready' },
    ],
  },
  {
    id: 'writing-calendar',
    name: 'Today calendar',
    category: 'Writing',
    description: "Today's month: each day's bar is as long as what I wrote that day, and each day says it in words",
    component: WritingCalendarDemo,
    layout: 'top',
    props: [
      { name: 'empty', description: 'A month with no writing yet', control: { type: 'boolean' }, defaultValue: false },
    ],
  },
  {
    id: 'writing-surface',
    name: 'Writing column',
    category: 'Writing',
    description: "the writing column: the Markdown file as typed, marks visible, with the floating format bar over a selection",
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
