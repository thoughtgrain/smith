import React from 'react'
import { Box, Text } from 'ink'
import { parseMarkdown, spansText, type Block, type Span } from '../markdown.ts'
import type { Theme } from '../theme.ts'

/** One run of styled text inside a paragraph. */
function SpanText({ span, theme }: { span: Span; theme: Theme }) {
  const s = new Set(span.styles)
  const color = s.has('code') ? theme.code : s.has('link') ? theme.info : s.has('muted') ? theme.muted : undefined
  return (
    <Text color={color} bold={s.has('strong')} italic={s.has('em')} strikethrough={s.has('del')} underline={s.has('link')}>
      {span.text}
    </Text>
  )
}

function Spans({ spans, theme, color, bold }: { spans: Span[]; theme: Theme; color?: string; bold?: boolean }) {
  return (
    <Text wrap="wrap" color={color ?? theme.text} bold={bold}>
      {spans.map((span, i) => <SpanText key={i} span={span} theme={theme} />)}
    </Text>
  )
}

function BlockView({ block, theme, width }: { block: Block; theme: Theme; width: number }) {
  switch (block.kind) {
    case 'heading':
      return <Spans spans={block.spans} theme={theme} bold color={block.level <= 2 ? theme.accent : theme.text} />
    case 'paragraph':
      return <Spans spans={block.spans} theme={theme} />
    case 'list':
      return (
        <Box flexDirection="column">
          {block.items.map((item, i) => (
            <Box key={i}>
              <Box width={block.ordered ? String(block.start + block.items.length).length + 2 : 2} flexShrink={0}>
                <Text color={theme.muted}>{block.ordered ? `${block.start + i}.` : '-'}</Text>
              </Box>
              <Spans spans={item} theme={theme} />
            </Box>
          ))}
        </Box>
      )
    case 'quote':
      return (
        <Box borderStyle="single" borderLeft borderTop={false} borderRight={false} borderBottom={false} borderColor={theme.rule} paddingLeft={1} flexDirection="column">
          {block.blocks.map((b, i) => <BlockView key={i} block={b} theme={theme} width={width - 2} />)}
        </Box>
      )
    case 'code':
      return (
        <Box flexDirection="column" borderStyle="single" borderLeft borderTop={false} borderRight={false} borderBottom={false} borderColor={theme.rule} paddingLeft={1}>
          {block.lang ? <Text color={theme.muted}>{block.lang}</Text> : null}
          <Text color={theme.code} wrap="truncate-end">{block.text}</Text>
        </Box>
      )
    case 'table': {
      const cols = block.header.length
      const widths = Array.from({ length: cols }, (_, c) =>
        Math.min(40, Math.max(spansText(block.header[c] ?? []).length, ...block.rows.map(r => spansText(r[c] ?? []).length))),
      )
      const row = (cells: Span[][], header: boolean, key: number) => (
        <Box key={key}>
          {cells.map((cell, c) => (
            <Box key={c} width={widths[c] + 2} flexShrink={0}>
              <Text color={header ? theme.text : theme.text} bold={header} wrap="truncate-end">{spansText(cell)}</Text>
            </Box>
          ))}
        </Box>
      )
      return (
        <Box flexDirection="column">
          {row(block.header, true, -1)}
          <Text color={theme.rule}>{'─'.repeat(Math.min(width, widths.reduce((a, b) => a + b + 2, 0)))}</Text>
          {block.rows.map((r, i) => row(r, false, i))}
        </Box>
      )
    }
    case 'rule':
      return <Text color={theme.rule}>{'─'.repeat(Math.max(4, Math.min(width, 48)))}</Text>
  }
}

export function Markdown({ source, theme, width }: { source: string; theme: Theme; width: number }) {
  const blocks = React.useMemo(() => parseMarkdown(source), [source])
  return (
    <Box flexDirection="column" gap={1}>
      {blocks.map((b, i) => <BlockView key={i} block={b} theme={theme} width={width} />)}
    </Box>
  )
}
