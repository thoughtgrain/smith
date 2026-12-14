/**
 * A drawing's layers as SVG. Each layer is a memoized component keyed by its node object: the
 * document is immutable and untouched nodes keep their identity (packages/draw ops.ts), so an edit
 * redraws only the layers it changed and their parents.
 *
 * The content is hidden from assistive tech by the canvas (aria-hidden); the layers tree is its
 * accessible copy.
 */

import * as React from 'react'
import {
  brushedStroke, getNode, gridBands, gridLines, layerTile, localMatrix, patternMarkup, meshQuads, pathData, strokeData, representativeColor, sortedStops, svgFilter, toSvg,
  type Drawing, type DrawNode, type FrameNode, type LinearPaint, type MeshPaint, type RadialPaint, type Radius, type SolidPaint, type TextNode,
  textDecorationValue, textOffsetY,
  fillMarkup, outlineOpen, type Paint,
} from '@craft-agent/draw'
import { layoutText } from './text-layout'

export interface RenderContext {
  doc: Drawing
  assets: Record<string, string | undefined>
  /** The text layer being edited in place, drawn by the editor instead */
  editingText?: string | null
  /** Whether frames draw their layout grids (Ctrl-G toggles it, like Figma) */
  showGrids?: boolean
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

function paint(p: SolidPaint) {
  return { color: p.color, opacity: p.opacity < 1 ? p.opacity : undefined }
}

/** A gradient paint server in the layer's own coordinates (the same geometry as the SVG export) */
export function Gradient({ id, p, width, height }: { id: string; p: LinearPaint | RadialPaint; width: number; height: number }) {
  const stops = sortedStops(p.stops).map((s, i) => (
    <stop key={i} offset={s.offset} stopColor={s.color} stopOpacity={s.opacity * p.opacity < 1 ? s.opacity * p.opacity : undefined} />
  ))
  if (p.type === 'linear') {
    return <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={p.from.x * width} y1={p.from.y * height} x2={p.to.x * width} y2={p.to.y * height}>{stops}</linearGradient>
  }
  return (
    <radialGradient id={id} gradientUnits="userSpaceOnUse" cx={0} cy={0} r={1}
      gradientTransform={`translate(${p.center.x * width} ${p.center.y * height}) scale(${p.radius.x * width} ${p.radius.y * height})`}>
      {stops}
    </radialGradient>
  )
}

/** A mesh as blended quads; a hairline of the same color closes the seams at any zoom */
const Mesh = React.memo(function Mesh({ p, width, height }: { p: MeshPaint; width: number; height: number }) {
  return (
    <>
      {meshQuads(p, width, height, 10).map((q, i) => (
        <polygon key={i} points={q.points.map(v => `${v.x},${v.y}`).join(' ')} fill={q.color} fillOpacity={q.opacity < 1 ? q.opacity : undefined}
          stroke={q.color} strokeOpacity={q.opacity < 1 ? q.opacity : undefined} strokeWidth={0.75} vectorEffect="non-scaling-stroke" />
      ))}
    </>
  )
})

/** A path's strokes follow every edge of its network; other shapes stroke their outline */
function strokeShape(node: DrawNode): ((props: React.SVGProps<SVGElement>) => React.ReactElement) | null {
  if (node.type !== 'path') return shape(node)
  const d = strokeData(node)
  return d ? p => <path d={d} {...(p as React.SVGProps<SVGPathElement>)} /> : null
}

/** One fill of a layer, drawn the same way the SVG export draws it */
function FillView({ node, f, i, ctx, outline }: { node: DrawNode; f: Paint; i: number; ctx: RenderContext; outline: (props: React.SVGProps<SVGElement>) => React.ReactElement }) {
  const id = `draw-paint-${node.id}-${i}`
  if (f.type === 'angular' || f.type === 'diamond' || f.type === 'image') {
    // No React component of its own: the exporter's markup, so canvas and export can't drift
    if (f.type === 'image' && !ctx.assets[f.asset]) return null
    const open = outlineOpen(node)
    if (!open) return null
    const markup = fillMarkup(node, { ...f, blendMode: undefined }, id, open, ctx.doc, { assetHref: a => ctx.assets[a] })
    return <g dangerouslySetInnerHTML={{ __html: markup }} />
  }
  if (f.type === 'solid') {
    const { color, opacity } = paint(f)
    return <React.Fragment>{outline({ fill: color, fillOpacity: opacity })}</React.Fragment>
  }
  if (f.type === 'pattern') {
    // The same <pattern> markup the SVG export writes (packages/draw geometry/pattern.ts)
    return (
      <React.Fragment>
        <defs dangerouslySetInnerHTML={{ __html: patternMarkup(id, f, f.source ? layerTile(ctx.doc, f.source, { assetHref: a => ctx.assets[a] }) : undefined) }} />
        {outline({ fill: `url(#${id})`, fillOpacity: f.opacity < 1 ? f.opacity : undefined })}
      </React.Fragment>
    )
  }
  if (f.type === 'mesh') {
    return (
      <React.Fragment>
        <clipPath id={id}>{outline({})}</clipPath>
        <g clipPath={`url(#${id})`}><Mesh p={f} width={node.width} height={node.height} /></g>
      </React.Fragment>
    )
  }
  return (
    <React.Fragment>
      <Gradient id={id} p={f} width={node.width} height={node.height} />
      {outline({ fill: `url(#${id})` })}
    </React.Fragment>
  )
}

function Painted({ node, ctx }: { node: DrawNode; ctx: RenderContext }) {
  const outline = shape(node)
  const lines = strokeShape(node)
  if (!outline && !lines) return null
  return (
    <>
      {outline && node.fills.map((f, i) => {
        const el = <FillView node={node} f={f} i={i} ctx={ctx} outline={outline} />
        if (!f.blendMode || f.blendMode === 'normal') return <React.Fragment>{el}</React.Fragment>
        return <g style={{ mixBlendMode: f.blendMode }}>{el}</g>
      })}
      {lines && node.strokes.map((s, i) => {
        if (s.width <= 0) return null
        const { color, opacity } = paint(s.paint)
        // Brushes and wobbles: geometry from packages/draw (brush.ts), drawn as the exports draw it
        const brushed = node.type === 'path' ? brushedStroke(node, s, node.id, i) : null
        if (brushed) {
          return brushed.kind === 'fill'
            ? <path key={`s${i}`} d={brushed.d} fill={color} fillOpacity={opacity} />
            : <path key={`s${i}`} d={brushed.d} fill="none" stroke={color} strokeOpacity={opacity} strokeWidth={s.width} strokeLinecap={s.cap} strokeLinejoin={s.join} strokeDasharray={s.dash.length ? s.dash.join(' ') : undefined} />
        }
        // Inside and outside strokes are drawn twice as wide with the wrong half cut away, the same
        // as the SVG export. Only a closed outline has an inside, so open paths stay centred.
        const align = outline && s.align && s.align !== 'center' ? s.align : 'center'
        const stroke = lines({
          fill: 'none',
          stroke: color,
          strokeOpacity: opacity,
          strokeWidth: align === 'center' ? s.width : s.width * 2,
          strokeLinecap: s.cap,
          strokeLinejoin: s.join,
          strokeDasharray: s.dash.length ? s.dash.join(' ') : undefined,
        })
        const id = `draw-stroke-${node.id}-${i}`
        if (align === 'inside') {
          return (
            <React.Fragment key={`s${i}`}>
              <clipPath id={id}>{outline!({})}</clipPath>
              <g clipPath={`url(#${id})`}>{stroke}</g>
            </React.Fragment>
          )
        }
        if (align === 'outside') {
          const pad = s.width * 2
          return (
            <React.Fragment key={`s${i}`}>
              <mask id={id} maskUnits="userSpaceOnUse" x={-pad} y={-pad} width={node.width + pad * 2} height={node.height + pad * 2}>
                <rect x={-pad} y={-pad} width={node.width + pad * 2} height={node.height + pad * 2} fill="#fff" />
                {outline!({ fill: '#000' })}
              </mask>
              <g mask={`url(#${id})`}>{stroke}</g>
            </React.Fragment>
          )
        }
        return <React.Fragment key={`s${i}`}>{stroke}</React.Fragment>
      })}
    </>
  )
}

export function TextBody({ node }: { node: TextNode }) {
  const { lines } = layoutText(node)
  const step = node.fontSize * node.lineHeight
  const top = textOffsetY(node, lines.length * step)
  const x = node.align === 'center' ? node.width / 2 : node.align === 'right' ? node.width : 0
  const fill = node.fills[0]
  const gradient = fill && (fill.type === 'linear' || fill.type === 'radial') ? fill : undefined
  const gradientId = `draw-paint-${node.id}-0`
  return (
    <>
    {gradient && <Gradient id={gradientId} p={gradient} width={node.width} height={node.height} />}
    <text
      fontFamily={node.fontFamily}
      fontSize={node.fontSize}
      fontWeight={node.fontWeight}
      fontStyle={node.italic ? 'italic' : undefined}
      letterSpacing={node.letterSpacing || undefined}
      fontVariant={node.textCase === 'small-caps' ? 'small-caps' : undefined}
      textDecoration={textDecorationValue(node)}
      textAnchor={node.align === 'center' ? 'middle' : node.align === 'right' ? 'end' : 'start'}
      dominantBaseline="central"
      fill={gradient ? `url(#${gradientId})` : fill ? representativeColor(fill) : 'none'}
      fillOpacity={fill && fill.opacity < 1 ? fill.opacity : undefined}
      style={{ whiteSpace: 'pre' }}
    >
      {lines.map((line, i) => (
        <tspan key={i} x={x} y={top + step / 2 + i * step}>{line || ' '}</tspan>
      ))}
    </text>
    </>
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
          <Painted node={node} ctx={ctx} />
          {node.clip && <clipPath id={clipId}>{outline({})}</clipPath>}
          <g clipPath={node.clip ? `url(#${clipId})` : undefined}>
            <Children ids={node.children} ctx={ctx} />
          </g>
          {ctx.showGrids && <Grids node={node} />}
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
      body = <Painted node={node} ctx={ctx} />
  }
  // Shadows and layer blur go through the same SVG filter the export writes; background blur
  // needs what's behind the layer, which an SVG filter can't see, so the canvas leaves it out
  const filterId = `draw-fx-${node.id}`
  const filter = node.effects?.length ? svgFilter(filterId, node, node.type === 'group' ? undefined : node) : ''
  const blend = node.blendMode && node.blendMode !== 'normal' ? node.blendMode : undefined
  return (
    <g transform={toSvg(localMatrix(node))} opacity={node.opacity < 1 ? node.opacity : undefined} style={blend ? { mixBlendMode: blend } : undefined} data-layer={node.id}>
      {filter ? (
        <>
          <defs dangerouslySetInnerHTML={{ __html: filter }} />
          <g filter={`url(#${filterId})`}>{body}</g>
        </>
      ) : body}
    </g>
  )
}, (a, b) =>
  a.node === b.node && a.ctx.assets === b.ctx.assets && a.ctx.editingText === b.ctx.editingText && a.ctx.showGrids === b.ctx.showGrids &&
  // Containers redraw with the drawing; so does a layer whose pattern tile is another layer, since editing that layer changes it
  ((!('children' in a.node) && !usesLayerTile(a.node)) || a.ctx.doc === b.ctx.doc))

function usesLayerTile(node: DrawNode): boolean {
  return node.fills.some(f => f.type === 'pattern' && !!f.source)
}

/** A frame's layout grids, over its content like Figma draws them. Bands are tinted; square grids are hairlines. */
function Grids({ node }: { node: FrameNode }) {
  if (!node.grids?.length) return null
  return (
    <g pointerEvents="none" data-grid>
      {node.grids.map((g, i) => {
        if (!g.visible) return null
        const bands = gridBands(g, node.width, node.height)
        return (
          <g key={i} fill={g.color} fillOpacity={g.opacity} stroke={g.color} strokeOpacity={Math.min(1, g.opacity * 4)}>
            {bands.map((b, j) =>
              b.axis === 'x'
                ? <rect key={j} x={b.start} width={b.size} height={node.height} strokeWidth={0} />
                : <rect key={j} y={b.start} width={node.width} height={b.size} strokeWidth={0} />,
            )}
            {gridLines(g, node.width).map(x => <line key={`x${x}`} x1={x} x2={x} y2={node.height} strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
            {gridLines(g, node.height).map(y => <line key={`y${y}`} y1={y} y2={y} x2={node.width} strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
          </g>
        )
      })}
    </g>
  )
}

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
