/**
 * A drawing's layers as SVG. Each layer is a memoized component keyed by its node object: the
 * document is immutable and untouched nodes keep their identity (packages/draw ops.ts), so an edit
 * redraws only the layers it changed and their parents.
 *
 * The content is hidden from assistive tech by the canvas (aria-hidden); the layers tree is its
 * accessible copy.
 */

import * as React from 'react'
import { getNode, localMatrix, pathData, toSvg, type Drawing, type DrawNode, type Paint, type Radius, type TextNode } from '@craft-agent/draw'
import { layoutText } from './text-layout'

export interface RenderContext {
  doc: Drawing
  assets: Record<string, string | undefined>
  /** The text layer being edited in place, drawn by the editor instead */
  editingText?: string | null
}

function radii(radius: Radius, w: number, h: number): [number, number, number, number] {
  const max = Math.min(w, h) / 2
  const list = typeof radius === 'number' ? [radius, radius, radius, radius] : radius
  return list.map(r => Math.max(0, Math.min(r, max))) as [number, number, number, number]
}

function roundedPath(w: number, h: number, [tl, tr, br, bl]: [number, number, number, number]): string {
  return `M${tl} 0H${w - tr}A${tr} ${tr} 0 0 1 ${w} ${tr}V${h - br}A${br} ${br} 0 0 1 ${w - br} ${h}H${bl}A${bl} ${bl} 0 0 1 0 ${h - bl}V${tl}A${tl} ${tl} 0 0 1 ${tl} 0Z`
}

/** The outline of a shape, as a function of the paint props, so fills and strokes share it */
function shape(node: DrawNode): ((props: React.SVGProps<SVGElement>) => React.ReactElement) | null {
  const { width: w, height: h } = node
  switch (node.type) {
    case 'frame':
    case 'rect': {
      const r = radii(node.radius, w, h)
      if (r.every(v => v === r[0])) return p => <rect width={w} height={h} rx={r[0] || undefined} {...(p as React.SVGProps<SVGRectElement>)} />
      const d = roundedPath(w, h, r)
      return p => <path d={d} {...(p as React.SVGProps<SVGPathElement>)} />
    }
    case 'ellipse':
      return p => <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} {...(p as React.SVGProps<SVGEllipseElement>)} />
    case 'path': {
      const d = pathData(node)
      return d ? p => <path d={d} fillRule={node.fillRule} {...(p as React.SVGProps<SVGPathElement>)} /> : null
    }
    default:
      return null
  }
}

function paint(p: Paint) {
  return { color: p.color, opacity: p.opacity < 1 ? p.opacity : undefined }
}

function Painted({ node }: { node: DrawNode }) {
  const outline = shape(node)
  if (!outline) return null
  return (
    <>
      {node.fills.map((f, i) => {
        const { color, opacity } = paint(f)
        return <React.Fragment key={`f${i}`}>{outline({ fill: color, fillOpacity: opacity })}</React.Fragment>
      })}
      {node.strokes.map((s, i) => {
        if (s.width <= 0) return null
        const { color, opacity } = paint(s.paint)
        return (
          <React.Fragment key={`s${i}`}>
            {outline({
              fill: 'none',
              stroke: color,
              strokeOpacity: opacity,
              strokeWidth: s.width,
              strokeLinecap: s.cap,
              strokeLinejoin: s.join,
              strokeDasharray: s.dash.length ? s.dash.join(' ') : undefined,
            })}
          </React.Fragment>
        )
      })}
    </>
  )
}

export function TextBody({ node }: { node: TextNode }) {
  const { lines } = layoutText(node)
  const step = node.fontSize * node.lineHeight
  const x = node.align === 'center' ? node.width / 2 : node.align === 'right' ? node.width : 0
  const fill = node.fills[0]
  return (
    <text
      fontFamily={node.fontFamily}
      fontSize={node.fontSize}
      fontWeight={node.fontWeight}
      fontStyle={node.italic ? 'italic' : undefined}
      letterSpacing={node.letterSpacing || undefined}
      textAnchor={node.align === 'center' ? 'middle' : node.align === 'right' ? 'end' : 'start'}
      dominantBaseline="central"
      fill={fill ? fill.color : 'none'}
      fillOpacity={fill && fill.opacity < 1 ? fill.opacity : undefined}
      style={{ whiteSpace: 'pre' }}
    >
      {lines.map((line, i) => (
        <tspan key={i} x={x} y={step / 2 + i * step}>{line || ' '}</tspan>
      ))}
    </text>
  )
}

const FIT = { fill: 'xMidYMid slice', fit: 'xMidYMid meet', stretch: 'none' } as const

interface ViewProps {
  node: DrawNode
  ctx: RenderContext
}

export const NodeView = React.memo(function NodeView({ node, ctx }: ViewProps) {
  if (!node.visible) return null
  let body: React.ReactNode = null
  switch (node.type) {
    case 'frame': {
      const clipId = `draw-clip-${node.id}`
      const outline = shape(node)!
      body = (
        <>
          <Painted node={node} />
          {node.clip && <clipPath id={clipId}>{outline({})}</clipPath>}
          <g clipPath={node.clip ? `url(#${clipId})` : undefined}>
            <Children ids={node.children} ctx={ctx} />
          </g>
        </>
      )
      break
    }
    case 'group':
      body = <Children ids={node.children} ctx={ctx} />
      break
    case 'text':
      body = ctx.editingText === node.id ? null : <TextBody node={node} />
      break
    case 'image': {
      const href = ctx.assets[node.asset]
      body = href
        ? <image href={href} width={node.width} height={node.height} preserveAspectRatio={FIT[node.fit]} />
        : <rect width={node.width} height={node.height} fill="var(--draw-missing, #d9d6cc)" />
      break
    }
    default:
      body = <Painted node={node} />
  }
  return (
    <g transform={toSvg(localMatrix(node))} opacity={node.opacity < 1 ? node.opacity : undefined} data-layer={node.id}>
      {body}
    </g>
  )
}, (a, b) => a.node === b.node && a.ctx.assets === b.ctx.assets && a.ctx.editingText === b.ctx.editingText && (!('children' in a.node) || a.ctx.doc === b.ctx.doc))

function Children({ ids, ctx }: { ids: string[]; ctx: RenderContext }) {
  return (
    <>
      {ids.map(id => {
        const child = getNode(ctx.doc, id)
        return child ? <NodeView key={id} node={child} ctx={ctx} /> : null
      })}
    </>
  )
}

/** A page's layers, back to front */
export function PageContent({ ids, ctx }: { ids: string[]; ctx: RenderContext }) {
  return <Children ids={ids} ctx={ctx} />
}
