import React from 'react'
import { Box, Text } from 'ink'
import { diffLines } from 'diff'
import type { Item } from '../transcript.ts'
import type { Theme } from '../theme.ts'
import { Markdown } from './Markdown.tsx'

const GUTTER = 2

export function ItemView({ item, theme, width, tool }: { item: Item; theme: Theme; width: number; tool?: Extract<Item, { kind: 'tool' }> }) {
  switch (item.kind) {
    case 'user':
      return (
        <Box marginTop={1}>
          <Box width={GUTTER} flexShrink={0}><Text color={theme.accent} bold>›</Text></Box>
          <Text color={theme.text} bold wrap="wrap">{item.text}</Text>
        </Box>
      )
    case 'assistant':
      return (
        <Box marginTop={1} paddingLeft={GUTTER}>
          <Markdown source={item.text} theme={theme} width={width - GUTTER} />
        </Box>
      )
    case 'tool':
      return <ToolLine item={item} theme={theme} width={width} />
    case 'notice': {
      const color = item.level === 'error' ? theme.danger : item.level === 'warning' ? theme.warning : theme.muted
      const word = item.level === 'error' ? 'Error' : item.level === 'warning' ? 'Warning' : 'Note'
      return (
        <Box marginTop={1} paddingLeft={GUTTER}>
          <Text color={color} bold>{word}  </Text>
          <Text color={item.level === 'info' ? theme.muted : theme.text} wrap="wrap">{item.text}</Text>
        </Box>
      )
    }
    case 'approval':
      return item.status === 'pending'
        ? <ApprovalCard item={item} theme={theme} width={width} tool={tool} />
        : (
          <Box paddingLeft={GUTTER}>
            <Text color={item.status === 'allowed' ? theme.success : theme.danger}>{item.status === 'allowed' ? 'Allowed' : 'Denied'}  </Text>
            <Text color={theme.muted} wrap="truncate-end">{item.request.command ?? item.request.description}</Text>
          </Box>
        )
  }
}

function ToolLine({ item, theme, width }: { item: Extract<Item, { kind: 'tool' }>; theme: Theme; width: number }) {
  const status = item.status === 'running' ? { word: 'running', color: theme.info } : item.status === 'failed' ? { word: 'failed', color: theme.danger } : { word: 'done', color: theme.success }
  const stats = editStats(item.input)
  const [name, ...rest] = item.label.split(' ')
  return (
    <Box paddingLeft={GUTTER}>
      <Text wrap="truncate-end">
        <Text color={theme.text} bold>{name}</Text>
        <Text color={theme.muted}> {rest.join(' ')}</Text>
        {stats ? <Text>  <Text color={theme.diffAdd}>{`+${stats.added}`}</Text> <Text color={theme.diffRemove}>{`-${stats.removed}`}</Text></Text> : null}
        {item.children ? <Text color={theme.muted}>{`  ${item.children} step${item.children === 1 ? '' : 's'}`}</Text> : null}
        <Text color={status.color}>{`  ${status.word}`}</Text>
      </Text>
    </Box>
  )
}

function ApprovalCard({ item, theme, width, tool }: { item: Extract<Item, { kind: 'approval' }>; theme: Theme; width: number; tool?: Extract<Item, { kind: 'tool' }> }) {
  const r = item.request
  const diff = tool ? diffFor(tool.input) : null
  const canRemember = r.canRemember !== false
  return (
    <Box marginTop={1} flexDirection="column" borderStyle="round" borderColor={theme.warning} paddingX={1} width={Math.min(width, 100)}>
      <Text color={theme.warning} bold>Craft wants to use {r.toolName}</Text>
      {r.description ? <Text color={theme.text} wrap="wrap">{r.description}</Text> : null}
      {r.command ? <Box marginTop={1}><Text color={theme.code} wrap="wrap">{r.command}</Text></Box> : null}
      {r.reason ? <Text color={theme.muted} wrap="wrap">Why: {r.reason}</Text> : null}
      {r.impact ? <Text color={theme.muted} wrap="wrap">Effect: {r.impact}</Text> : null}
      {diff ? <DiffView lines={diff} theme={theme} /> : null}
      <Box marginTop={1}>
        <Text color={theme.text}>
          <Text bold>y</Text><Text color={theme.muted}> allow once   </Text>
          {canRemember ? <><Text bold>a</Text><Text color={theme.muted}> always allow   </Text></> : null}
          <Text bold>n</Text><Text color={theme.muted}> deny</Text>
        </Text>
      </Box>
    </Box>
  )
}

interface DiffLine { sign: '+' | '-' | ' '; text: string }

const MAX_DIFF_LINES = 40

/** The change an Edit or Write would make, as diff lines (context kept short). */
export function diffFor(input: Record<string, unknown>): DiffLine[] | null {
  const oldStr = typeof input.old_string === 'string' ? input.old_string : undefined
  const newStr = typeof input.new_string === 'string' ? input.new_string : typeof input.content === 'string' ? input.content : undefined
  if (newStr === undefined) return null
  const lines: DiffLine[] = []
  for (const part of diffLines(oldStr ?? '', newStr)) {
    const sign: DiffLine['sign'] = part.added ? '+' : part.removed ? '-' : ' '
    const body = part.value.replace(/\n$/, '').split('\n')
    if (sign === ' ' && body.length > 4) {
      lines.push(...body.slice(0, 2).map(text => ({ sign, text })), { sign, text: '…' }, ...body.slice(-2).map(text => ({ sign, text })))
    } else {
      lines.push(...body.map(text => ({ sign, text })))
    }
  }
  return lines
}

function DiffView({ lines, theme }: { lines: DiffLine[]; theme: Theme }) {
  const shown = lines.slice(0, MAX_DIFF_LINES)
  return (
    <Box marginTop={1} flexDirection="column">
      {shown.map((l, i) => (
        <Text key={i} color={l.sign === '+' ? theme.diffAdd : l.sign === '-' ? theme.diffRemove : theme.muted} wrap="truncate-end">
          {l.sign} {l.text}
        </Text>
      ))}
      {lines.length > shown.length ? <Text color={theme.muted}>{`${lines.length - shown.length} more lines`}</Text> : null}
    </Box>
  )
}

function editStats(input: Record<string, unknown>): { added: number; removed: number } | null {
  if (typeof input.new_string !== 'string' || typeof input.old_string !== 'string') return null
  let added = 0
  let removed = 0
  for (const part of diffLines(input.old_string, input.new_string)) {
    const n = part.count ?? part.value.split('\n').length
    if (part.added) added += n
    if (part.removed) removed += n
  }
  return { added, removed }
}
