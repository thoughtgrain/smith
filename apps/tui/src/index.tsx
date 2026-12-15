#!/usr/bin/env bun
/**
 * smith: Smith in the terminal.
 *
 *   smith                 a new session in this folder (Coding mode, Ask)
 *   smith --continue      the latest session in this folder
 *   smith --resume <id>   a particular session
 *   smith --plain         one line after another, for screen readers and pipes
 *   smith --theme light   or dark; otherwise it follows the terminal or macOS
 *
 * It talks to the Smith app that's running on this Mac, so sessions, models, sources, skills
 * and approvals are the app's own; a session started here is in the app's list too.
 */

import React from 'react'
import { render } from 'ink'
import { realpathSync } from 'fs'
import { App } from './ui/App.tsx'
import { NotRunningError, SessionController, findEndpoint } from './connection.ts'
import { runPlain } from './plain.ts'
import { detectTheme } from './theme.ts'
import type { PermissionMode } from './transcript.ts'
import { inRex, rexReporter } from './rex-status.ts'

interface Args {
  plain: boolean
  theme?: string
  resume?: string
  continue: boolean
  mode?: PermissionMode
  url?: string
  token?: string
  workspace?: string
  help: boolean
  prompt?: string
}

const USAGE = `smith: Smith in the terminal

  smith [message]           start a session in this folder; the message is sent first
  smith --continue          pick up the latest session in this folder
  smith --resume <id>       open a particular session
  smith --mode <mode>       explore, ask (default) or execute for a new session
  smith --plain             plain line-by-line output, for screen readers and pipes
  smith --theme <name>      dark or light (default: follow the terminal or macOS)
  smith --workspace <name>  a Smith workspace other than the first

Smith must be open. In a session, type /help for keys and commands.`

function parseArgs(argv: string[]): Args {
  const a: Args = { plain: false, continue: false, help: false }
  const words: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i]
    switch (v) {
      case '--plain': a.plain = true; break
      case '--theme': a.theme = argv[++i]; break
      case '--resume': case '-r': a.resume = argv[++i]; break
      case '--continue': case '-c': a.continue = true; break
      case '--mode': {
        const m = argv[++i]
        a.mode = m === 'explore' ? 'safe' : m === 'execute' ? 'allow-all' : m === 'ask' ? 'ask' : undefined
        break
      }
      case '--url': a.url = argv[++i]; break
      case '--token': a.token = argv[++i]; break
      case '--workspace': a.workspace = argv[++i]; break
      case '--help': case '-h': a.help = true; break
      default: words.push(v)
    }
  }
  if (words.length) a.prompt = words.join(' ')
  return a
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    console.log(USAGE)
    return
  }
  // Smith compares folders as written, so use the real path (right case, no symlinks)
  const folder = realpathSync(process.cwd())

  let controller: SessionController
  try {
    controller = await SessionController.connect(findEndpoint({ url: args.url, token: args.token ?? process.env.SMITH_SERVER_TOKEN }), args.workspace)
  } catch (e) {
    console.error(e instanceof NotRunningError || e instanceof Error ? e.message : String(e))
    process.exit(1)
  }

  try {
    if (args.resume) {
      await controller.open(args.resume)
    } else if (args.continue) {
      const latest = (await controller.listSessions(folder)).find(s => s.workingDirectory === folder)
      if (latest) await controller.open(latest.id)
      else await controller.create(folder, args.mode)
    } else {
      await controller.create(folder, args.mode)
    }
    if (args.prompt) await controller.send(args.prompt)
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e))
    controller.close()
    process.exit(1)
  }

  // Inside Rex, its tab shows whether this session is working, waiting on me, done or failed
  const rex = inRex(process.env) && process.stdout.isTTY ? rexReporter(text => { process.stdout.write(text) }) : null
  if (rex) {
    controller.subscribe(rex.update)
    rex.update(controller.current)
    process.on('exit', () => rex.clear())
  }

  const plain = args.plain || !process.stdout.isTTY || process.env.TERM === 'dumb'
  if (plain) {
    await runPlain(controller, folder)
  } else {
    const app = render(<App controller={controller} folder={folder} initialTheme={detectTheme(args.theme)} />, { exitOnCtrlC: false })
    await app.waitUntilExit()
  }
  controller.close()
  process.exit(0)
}

void main()
