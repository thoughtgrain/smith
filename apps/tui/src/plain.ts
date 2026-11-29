/**
 * The plain view: one line after another, nothing redrawn, no colour unless asked for. Full-screen
 * terminal apps repaint as they go, which a screen reader reads as noise or not at all; here each
 * thing is printed once, in order, with words for what it is ("Craft:", "Step:", "Request:"),
 * so VoiceOver reads the conversation as it happens. It's also what runs when the output isn't a
 * terminal, so `craft --plain` works in pipes and logs.
 */

import { createInterface } from 'readline'
import { basename } from 'path'
import { COMMANDS, parseCommand } from './commands.ts'
import { MODE_HINTS, MODE_NAMES, type SessionController } from './connection.ts'
import { toPlain } from './markdown.ts'
import { isSettled, type Item, type Transcript } from './transcript.ts'

let sessionsShown: Array<{ id: string }> = []

export function runPlain(controller: SessionController, folder: string, out: NodeJS.WritableStream = process.stdout): Promise<void> {
  const write = (line = '') => out.write(`${line}\n`)
  const printed = new Set<string>()
  let streamed = new Map<string, number>()
  let answering: string | null = null

  const describe = (t: Transcript) =>
    write(`Session: ${t.name}. Folder: ${basename(t.workingDirectory ?? folder)}. Mode: ${MODE_NAMES[t.mode]}, ${MODE_HINTS[t.mode]}.`)

  const print = (item: Item, t: Transcript) => {
    switch (item.kind) {
      case 'user': write(`You: ${item.text}`); break
      case 'assistant': write(`Craft: ${toPlain(item.text)}`); break
      case 'tool': write(item.status === 'failed' ? `Step failed: ${item.label}.` : `Step: ${item.label}.`); break
      case 'notice': write(`${item.level === 'error' ? 'Error' : item.level === 'warning' ? 'Warning' : 'Note'}: ${item.text}`); break
      case 'approval':
        if (item.status === 'pending') {
          const r = item.request
          write(`Request: Craft wants to use ${r.toolName}. ${r.description}`)
          if (r.command) write(`Command: ${r.command}`)
          write(`Type yes to allow once${r.canRemember !== false ? ', always to always allow' : ''}, or no to deny.`)
          answering = item.id
        } else {
          write(`${item.status === 'allowed' ? 'Allowed' : 'Denied'}.`)
        }
        break
    }
    void t
  }

  const flush = (t: Transcript) => {
    for (const item of t.items) {
      // Steps are announced when they start, and again only if they fail
      // A reply keeps its turn while streaming and when finished, even if its id changes
      const id = item.kind === 'assistant' && item.turnId ? `turn:${item.turnId}` : item.id
      const key = `${id}:${item.kind === 'approval' ? item.status : item.kind === 'tool' && item.status === 'failed' ? 'failed' : ''}`
      if (printed.has(key)) continue
      // Streaming replies are printed as they arrive, then finished with a new line
      if (item.kind === 'assistant' && item.streaming) {
        const sent = streamed.get(id) ?? 0
        if (sent === 0) out.write('Craft: ')
        out.write(item.text.slice(sent))
        streamed.set(id, item.text.length)
        continue
      }
      if (item.kind === 'assistant' && streamed.has(id)) {
        out.write(item.text.slice(streamed.get(id)) + '\n')
        streamed.delete(id)
        printed.add(key)
        continue
      }
      printed.add(key)
      print(item, t)
    }
  }

  const start = (t: Transcript) => {
    printed.clear()
    streamed = new Map()
    describe(t)
    flush(t)
  }

  let wasProcessing = false
  controller.subscribe(t => {
    flush(t)
    if (wasProcessing && !t.processing) write('Craft is done. Your turn.')
    wasProcessing = t.processing
  })
  if (controller.current) start(controller.current)
  write('Type a message and press Enter. /help lists commands.')

  const rl = createInterface({ input: process.stdin, output: out as NodeJS.WritableStream, terminal: false })
  return new Promise(resolve => {
    rl.on('close', () => resolve())
    rl.on('line', async raw => {
      const text = raw.trim()
      if (!text) return
      const t = controller.current
      if (answering && /^(y|yes|a|always|n|no)$/i.test(text)) {
        const id = answering
        answering = null
        const word = text.toLowerCase()
        await controller.answer(id, word.startsWith('y') || word.startsWith('a'), word.startsWith('a')).catch(e => write(`Error: ${e.message}`))
        return
      }
      const cmd = parseCommand(text)
      try {
        if (!cmd) return void (await controller.send(text))
        switch (cmd.name) {
          case 'new': return start(await controller.create(folder))
          case 'sessions': {
            const list = await controller.listSessions(folder)
            list.slice(0, 15).forEach((s, i) => write(`${i + 1}. ${s.name || 'Untitled'}${s.workingDirectory === folder ? ', this folder' : ''}`))
            write('Type /open-session followed by a number to switch.')
            sessionsShown = list
            return
          }
          case 'mode':
            if (!cmd.mode) return write('Use /mode explore, /mode ask or /mode execute.')
            await controller.setMode(cmd.mode)
            return write(`Mode: ${MODE_NAMES[cmd.mode]}, ${MODE_HINTS[cmd.mode]}.`)
          case 'stop': return void (await controller.stop())
          case 'help': return COMMANDS.forEach(c => write(`/${c.name}${c.args ? ` ${c.args}` : ''}: ${c.help}`))
          case 'quit': return rl.close()
          case 'open': return write(`Open this in Craft: craftagents://allSessions/session/${t?.sessionId}`)
          case 'theme': return write('The plain view has no colours to change.')
          case 'unknown': {
            const m = /^\/open-session\s+(\d+)$/.exec(text)
            if (m && sessionsShown[Number(m[1]) - 1]) return start(await controller.open(sessionsShown[Number(m[1]) - 1].id))
            return write(`No command ${cmd.text}. /help lists them.`)
          }
        }
      } catch (e) {
        write(`Error: ${e instanceof Error ? e.message : String(e)}`)
      }
    })
  })
}

