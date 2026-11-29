/**
 * The full-screen view. Finished items are printed once above (Ink's Static), so long sessions
 * stay fast and the terminal's own scrollback holds the history; the live part at the bottom is
 * the reply being written, any approval waiting on me, the input and a status line.
 */

import React from 'react'
import { Box, Static, Text, useApp, useInput, useStdout } from 'ink'
import { execFile } from 'child_process'
import { basename } from 'path'
import { COMMANDS, matchCommands, parseCommand } from '../commands.ts'
import { MODE_HINTS, MODE_NAMES, nextMode, sessionLink, type SessionController, type SessionSummary } from '../connection.ts'
import { isSettled, type Item, type Transcript } from '../transcript.ts'
import { THEMES, type Theme, type ThemeName } from '../theme.ts'
import { ItemView } from './Items.tsx'

export interface AppProps {
  controller: SessionController
  folder: string
  initialTheme: ThemeName
  /** For tests and the screenshot script: don't open apps or quit the process */
  sandboxed?: boolean
}

type Overlay = { kind: 'sessions'; list: SessionSummary[]; index: number } | { kind: 'help' } | null

export function App({ controller, folder, initialTheme, sandboxed }: AppProps) {
  const { exit } = useApp()
  const { stdout } = useStdout()
  const width = Math.max(40, (stdout?.columns ?? 100) - 1)
  const [themeName, setThemeName] = React.useState<ThemeName>(initialTheme)
  const theme = THEMES[themeName]
  const [t, setT] = React.useState<Transcript | null>(controller.current)
  const [input, setInputState] = React.useState('')
  // Keys can arrive faster than renders, so the handler reads and writes the input through a ref
  const inputRef = React.useRef('')
  const setInput = (next: string | ((s: string) => string)) => {
    inputRef.current = typeof next === 'function' ? next(inputRef.current) : next
    setInputState(inputRef.current)
  }
  const [overlay, setOverlay] = React.useState<Overlay>(null)
  const [flash, setFlash] = React.useState<string | null>(null)
  // Bumped when the session changes, so the printed history starts over
  const [epoch, setEpoch] = React.useState(0)

  React.useEffect(() => controller.subscribe(setT), [controller])

  const say = (msg: string) => setFlash(msg)
  const fail = (e: unknown) => say(e instanceof Error ? e.message : String(e))

  const switchTo = async (load: () => Promise<Transcript>) => {
    try {
      await load()
      if (!sandboxed) stdout?.write('\x1b[2J\x1b[3J\x1b[H')
      setEpoch(e => e + 1)
      setOverlay(null)
      setFlash(null)
    } catch (e) {
      fail(e)
    }
  }

  const pending = t?.items.find((i): i is Extract<Item, { kind: 'approval' }> => i.kind === 'approval' && i.status === 'pending')

  const run = async (text: string) => {
    const cmd = parseCommand(text)
    if (!cmd) {
      if (!t) return
      setFlash(null)
      await controller.send(text).catch(fail)
      return
    }
    switch (cmd.name) {
      case 'new': return switchTo(() => controller.create(folder, t?.mode === 'guarded' ? 'ask' : t?.mode))
      case 'sessions': {
        const list = await controller.listSessions(folder).catch(e => { fail(e); return [] })
        setOverlay({ kind: 'sessions', list, index: 0 })
        return
      }
      case 'mode':
        if (!cmd.mode) return say('Use /mode explore, /mode ask or /mode execute.')
        return controller.setMode(cmd.mode).catch(fail)
      case 'stop': return controller.stop().catch(fail)
      case 'open':
        if (!t) return
        if (!sandboxed) execFile('open', [sessionLink(t.sessionId)], err => err && fail(err))
        return say('Opened in Smith.')
      case 'theme': {
        const next = cmd.theme ?? (themeName === 'dark' ? 'light' : 'dark')
        setThemeName(next)
        return say(`${next === 'dark' ? 'Dark' : 'Light'} colours.`)
      }
      case 'help': return setOverlay({ kind: 'help' })
      case 'quit': return exit()
      case 'unknown': return say(`No command ${cmd.text}. Type /help for the list.`)
    }
  }

  useInput((ch, key) => {
    const input = inputRef.current
    // Overlays take the keys while they're open
    if (overlay?.kind === 'help') {
      if (key.escape || key.return || ch === 'q') setOverlay(null)
      return
    }
    if (overlay?.kind === 'sessions') {
      if (key.escape) return setOverlay(null)
      if (key.upArrow) return setOverlay({ ...overlay, index: Math.max(0, overlay.index - 1) })
      if (key.downArrow) return setOverlay({ ...overlay, index: Math.min(overlay.list.length - 1, overlay.index + 1) })
      if (key.return && overlay.list[overlay.index]) {
        const id = overlay.list[overlay.index].id
        void switchTo(() => controller.open(id))
      }
      return
    }

    if (key.ctrl && ch === 'c') return exit()

    // An approval waiting on me answers to single keys while the input is empty
    if (pending && input === '') {
      if (ch === 'y') return void controller.answer(pending.id, true).catch(fail)
      if (ch === 'a' && pending.request.canRemember !== false) return void controller.answer(pending.id, true, true).catch(fail)
      if (ch === 'n') return void controller.answer(pending.id, false).catch(fail)
    }

    if (key.escape) {
      if (input) return setInput('')
      if (t?.processing) return void controller.stop().catch(fail)
      return
    }
    if (key.tab && t) {
      const suggestions = matchCommands(input)
      if (suggestions.length === 1 && input !== `/${suggestions[0].name}`) return setInput(`/${suggestions[0].name}${suggestions[0].args ? ' ' : ''}`)
      return void controller.setMode(nextMode(t.mode)).catch(fail)
    }
    if (key.return) {
      const text = input.trim()
      if (!text) return
      setInput('')
      void run(text)
      return
    }
    if (key.backspace || key.delete) return setInput(s => s.slice(0, -1))
    if (key.ctrl && ch === 'u') return setInput('')
    if (key.ctrl || key.meta || key.upArrow || key.downArrow || key.leftArrow || key.rightArrow) return
    if (ch) setInput(s => s + ch)
  })

  if (!t) return <Text color={theme.muted}>Opening a session…</Text>

  // Everything up to the first item that can still change is printed once and left alone
  const firstLive = t.items.findIndex(i => !isSettled(i))
  const settled = firstLive < 0 ? t.items : t.items.slice(0, firstLive)
  const live = firstLive < 0 ? [] : t.items.slice(firstLive)
  const toolFor = (item: Item) =>
    item.kind === 'approval' && item.toolUseId ? t.items.find((x): x is Extract<Item, { kind: 'tool' }> => x.kind === 'tool' && x.id === item.toolUseId) : undefined

  return (
    <Box flexDirection="column">
      <Static key={`${t.sessionId}-${epoch}`} items={[{ kind: 'header' as const, id: 'header' }, ...settled]}>
        {item =>
          'kind' in item && item.kind === 'header'
            ? <Header key="header" t={t} theme={theme} folder={folder} />
            : <ItemView key={item.id} item={item as Item} theme={theme} width={width} />}
      </Static>

      {live.map(item => <ItemView key={item.id} item={item} theme={theme} width={width} tool={toolFor(item)} />)}

      {overlay?.kind === 'sessions' ? <SessionPicker overlay={overlay} theme={theme} folder={folder} width={width} current={t.sessionId} /> : null}
      {overlay?.kind === 'help' ? <Help theme={theme} /> : null}

      <Box marginTop={1} flexDirection="column">
        {t.processing || t.status ? <Working theme={theme} label={t.status ?? (pending ? 'Waiting for you' : 'Working')} /> : null}
        <InputBox input={input} theme={theme} width={width} disabled={!!overlay} hint={pending ? 'Answer the request above, or type to reply' : undefined} />
        <Suggestions input={input} theme={theme} />
        <StatusLine t={t} theme={theme} folder={folder} flash={flash} />
      </Box>
    </Box>
  )
}

function Header({ t, theme, folder }: { t: Transcript; theme: Theme; folder: string }) {
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Text>
        <Text color={theme.accent} bold>Smith</Text>
        <Text color={theme.muted}>{'  '}{t.workingDirectory ?? folder}</Text>
      </Text>
    </Box>
  )
}

function Working({ theme, label }: { theme: Theme; label: string }) {
  const [frame, setFrame] = React.useState(0)
  React.useEffect(() => {
    const id = setInterval(() => setFrame(f => (f + 1) % 4), 400)
    return () => clearInterval(id)
  }, [])
  return (
    <Box paddingLeft={2}>
      <Text color={theme.info}>{label}{'.'.repeat(frame)}</Text>
    </Box>
  )
}

function InputBox({ input, theme, width, disabled, hint }: { input: string; theme: Theme; width: number; disabled: boolean; hint?: string }) {
  return (
    <Box borderStyle="round" borderColor={disabled ? theme.rule : theme.muted} paddingX={1} width={width}>
      <Box width={2} flexShrink={0}><Text color={theme.accent} bold>›</Text></Box>
      {input
        ? <Text color={theme.text} wrap="wrap">{input}<Text inverse> </Text></Text>
        : <Text color={theme.muted}><Text inverse> </Text>{hint ?? 'Ask Smith, or type / for commands'}</Text>}
    </Box>
  )
}

function Suggestions({ input, theme }: { input: string; theme: Theme }) {
  const matches = matchCommands(input)
  if (!matches.length) return null
  return (
    <Box flexDirection="column" paddingLeft={2}>
      {matches.map(c => (
        <Text key={c.name}>
          <Text color={theme.accent}>/{c.name}</Text>
          {c.args ? <Text color={theme.muted}> {c.args}</Text> : null}
          <Text color={theme.muted}>{'  '}{c.help}</Text>
        </Text>
      ))}
    </Box>
  )
}

function StatusLine({ t, theme, folder, flash }: { t: Transcript; theme: Theme; folder: string; flash: string | null }) {
  const modeColor = t.mode === 'allow-all' ? theme.warning : t.mode === 'safe' ? theme.info : theme.accent
  return (
    <Box paddingX={1} justifyContent="space-between">
      <Text wrap="truncate-end">
        <Text color={theme.text}>{t.name}</Text>
        <Text color={theme.muted}>{'  ·  '}{basename(t.workingDirectory ?? folder)}{'  ·  '}</Text>
        <Text color={modeColor} bold>{MODE_NAMES[t.mode]}</Text>
        <Text color={theme.muted}> {MODE_HINTS[t.mode]}</Text>
        {flash ? <Text color={theme.text}>{'  ·  '}{flash}</Text> : null}
      </Text>
      <Box flexShrink={0} marginLeft={2}><Text color={theme.muted}>Tab mode  Esc stop  /help</Text></Box>
    </Box>
  )
}

function SessionPicker({ overlay, theme, folder, width, current }: { overlay: Extract<Overlay, { kind: 'sessions' }>; theme: Theme; folder: string; width: number; current: string }) {
  const start = Math.max(0, Math.min(overlay.index - 4, overlay.list.length - 10))
  const shown = overlay.list.slice(start, start + 10)
  return (
    <Box marginTop={1} flexDirection="column" borderStyle="round" borderColor={theme.accent} paddingX={1} width={Math.min(width, 90)}>
      <Text color={theme.accent} bold>Sessions</Text>
      {overlay.list.length === 0 ? <Text color={theme.muted}>No sessions yet.</Text> : null}
      {shown.map((s, i) => {
        const selected = start + i === overlay.index
        const here = s.workingDirectory === folder
        return (
          <Text key={s.id} wrap="truncate-end" inverse={selected}>
            <Text color={selected ? undefined : theme.text}>{selected ? '› ' : '  '}{s.name || 'Untitled'}</Text>
            <Text color={selected ? undefined : theme.muted}>
              {here ? '  this folder' : s.workingDirectory ? `  ${basename(s.workingDirectory)}` : ''}
              {s.id === current ? '  open now' : ''}
              {s.isProcessing ? '  working' : ''}
            </Text>
          </Text>
        )
      })}
      <Text color={theme.muted}>Up and Down to choose, Enter to open, Esc to close</Text>
    </Box>
  )
}

function Help({ theme }: { theme: Theme }) {
  const keys: Array<[string, string]> = [
    ['Enter', 'send'],
    ['Esc', 'stop the reply, or clear what you typed'],
    ['Tab', 'change mode: Explore, Ask, Execute'],
    ['y, a, n', 'answer a request: allow once, always allow, deny'],
    ['Ctrl+U', 'clear the input'],
    ['Ctrl+C', 'quit (the session stays in Smith)'],
  ]
  return (
    <Box marginTop={1} flexDirection="column" borderStyle="round" borderColor={theme.accent} paddingX={1}>
      <Text color={theme.accent} bold>Keys</Text>
      {keys.map(([k, v]) => (
        <Text key={k}><Text color={theme.text} bold>{k.padEnd(10)}</Text><Text color={theme.muted}>{v}</Text></Text>
      ))}
      <Box marginTop={1}><Text color={theme.accent} bold>Commands</Text></Box>
      {COMMANDS.map(c => (
        <Text key={c.name}><Text color={theme.text} bold>{`/${c.name}`.padEnd(10)}</Text><Text color={theme.muted}>{c.help}</Text></Text>
      ))}
      <Box marginTop={1}><Text color={theme.muted}>Esc to close</Text></Box>
    </Box>
  )
}
