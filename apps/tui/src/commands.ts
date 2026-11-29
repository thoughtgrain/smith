/** Slash commands, shared by both views. */

import type { PermissionMode } from './transcript.ts'

export interface CommandInfo {
  name: string
  args?: string
  help: string
}

export const COMMANDS: CommandInfo[] = [
  { name: 'new', help: 'Start a new session in this folder' },
  { name: 'sessions', help: 'Switch to another session' },
  { name: 'mode', args: 'explore | ask | execute', help: 'Change what Craft may do without asking' },
  { name: 'stop', help: 'Stop the current reply' },
  { name: 'open', help: 'Open this session in the Craft app' },
  { name: 'theme', args: 'dark | light', help: 'Switch colours' },
  { name: 'help', help: 'Keys and commands' },
  { name: 'quit', help: 'Leave (the session stays in Craft)' },
]

export type Command =
  | { name: 'new' | 'sessions' | 'stop' | 'open' | 'help' | 'quit' }
  | { name: 'mode'; mode?: PermissionMode }
  | { name: 'theme'; theme?: 'dark' | 'light' }
  | { name: 'unknown'; text: string }

const MODE_WORDS: Record<string, PermissionMode> = {
  explore: 'safe', safe: 'safe', 'read-only': 'safe',
  ask: 'ask',
  execute: 'allow-all', 'allow-all': 'allow-all', auto: 'allow-all',
}

/** null when the text isn't a command and should be sent as a message. */
export function parseCommand(text: string): Command | null {
  const trimmed = text.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return null
  const [word, arg] = trimmed.slice(1).split(/\s+/, 2)
  const name = word.toLowerCase()
  switch (name) {
    case 'new': case 'sessions': case 'stop': case 'open': case 'help': case 'quit':
      return { name }
    case 'exit': return { name: 'quit' }
    case 'mode': return { name: 'mode', mode: arg ? MODE_WORDS[arg.toLowerCase()] : undefined }
    case 'theme': return { name: 'theme', theme: arg === 'dark' || arg === 'light' ? arg : undefined }
    default: return { name: 'unknown', text: trimmed }
  }
}

/** Commands whose name starts with what's been typed after the slash. */
export function matchCommands(text: string): CommandInfo[] {
  if (!text.startsWith('/') || text.includes(' ')) return []
  const typed = text.slice(1).toLowerCase()
  return COMMANDS.filter(c => c.name.startsWith(typed))
}
