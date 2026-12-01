/**
 * Spike 1, redone for Smith (docs/workbench/plan.md, step 0): the real Workbench canvas with 500
 * nodes in a sandboxed frame, driven by synthetic input, measured, and judged against the gate.
 *
 *   Hover sweep: 1,000 pointer moves across the nodes. Each is timed from dispatch until the
 *                overlay's DOM changes (hit test plus React commit).
 *   Pan:         240 wheel steps, one per animation frame, with a selection showing. Frame
 *                intervals come from requestAnimationFrame.
 *
 * Gate (the Swift spike's numbers): overlay p95 ≤ 4 ms per event; frame interval p95 ≤ 1.5× the
 * display's; at most 5% of intervals longer than that; at least 500 nodes rendered. It runs here in
 * any Chromium, but the gate counts on the Mac, in Electron, at 120 Hz.
 */

import * as React from 'react'
import type { ComponentEntry } from './types'
import { flattenLayers, type CanvasFrame, type IRNode } from '@craft-agent/workbench/canvas'
import { Canvas } from '@/components/workbench/Canvas'

const COLUMNS = 20

/** A synthetic page: one root, 25 rows of 20 cards, each card with a label */
function synthetic(cards: number): { roots: IRNode[]; frame: CanvasFrame } {
  const ref = { file: 'Bench.tsx', start: 0, end: 0, line: 1, column: 0 }
  const node = (id: string, tag: string, classes: string[], children: IRNode[] = [], text?: string): IRNode =>
    ({ id, kind: text ? 'text' : 'element', ...(text ? { text } : { tag }), classes, classSource: 'literal', style: {}, props: {}, children, sourceRef: ref })
  const rows: IRNode[] = []
  for (let r = 0; r < Math.ceil(cards / COLUMNS); r++) {
    const kids: IRNode[] = []
    for (let c = 0; c < COLUMNS && r * COLUMNS + c < cards; c++) {
      const id = `r0.${r}.${c}`
      kids.push(node(id, 'div', ['card'], [node(`${id}.0`, 'span', ['label'], [node(`${id}.0.0`, '', [], [], `Card ${r * COLUMNS + c + 1}`)])]))
    }
    rows.push(node(`r0.${r}`, 'div', ['row'], kids))
  }
  const root = node('r0', 'main', ['page'], rows)
  const render = (n: IRNode): string => n.kind === 'text' ? n.text! : `<${n.tag} data-wb-id="${n.id}" class="${n.classes.join(' ')}">${n.children.map(render).join('')}</${n.tag}>`
  return { roots: [root], frame: { rootId: 'r0', name: 'Bench', body: render(root) } }
}

const CSS = `.page{display:flex;flex-direction:column;gap:8px;padding:16px;font:12px system-ui;background:#f4f1ea}
.row{display:flex;gap:8px}.card{flex:1;height:36px;border-radius:6px;background:#fff;box-shadow:0 0 0 1px #d9d3c6;display:flex;align-items:center;justify-content:center}`

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0
}

interface Result {
  nodes: number
  hoverP50: number
  hoverP95: number
  frameInterval: number
  frameP95: number
  dropped: number
  pass: boolean
}

function BenchDemo({ cards = 250 }: { cards?: number }) {
  const { roots, frame } = React.useMemo(() => synthetic(cards), [cards])
  const layers = React.useMemo(() => flattenLayers(roots), [roots])
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [result, setResult] = React.useState<Result | null>(null)
  const [running, setRunning] = React.useState(false)
  const host = React.useRef<HTMLDivElement>(null)

  async function run() {
    setRunning(true)
    setResult(null)
    const canvas = host.current?.querySelector<HTMLElement>('[aria-roledescription]')
    if (!canvas) return
    const frameDoc = host.current!.querySelector('iframe')
    const rect = canvas.getBoundingClientRect()
    const wait = () => new Promise<number>(r => requestAnimationFrame(r))

    // Hover sweep: time from dispatch to the overlay changing
    const hover: number[] = []
    for (let i = 0; i < 1000; i++) {
      const x = rect.left + 80 + ((i * 37) % Math.max(1, rect.width - 160))
      const y = rect.top + 80 + ((i * 53) % Math.max(1, rect.height - 160))
      const changed = new Promise<number>(resolve => {
        const mo = new MutationObserver(() => { mo.disconnect(); resolve(performance.now()) })
        mo.observe(canvas, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] })
        setTimeout(() => { mo.disconnect(); resolve(-1) }, 50)
      })
      const t0 = performance.now()
      canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, bubbles: true }))
      const t1 = await changed
      if (t1 > 0) hover.push(t1 - t0)
      if (i % 50 === 0) await wait()
    }

    // Pan: one wheel step per animation frame, with a selection showing
    setSelectedId('r0.3.4')
    await wait()
    const stamps: number[] = []
    for (let i = 0; i < 240; i++) {
      canvas.dispatchEvent(new WheelEvent('wheel', { deltaX: i < 120 ? 3 : -3, deltaY: i % 40 < 20 ? 2 : -2, clientX: rect.left + 200, clientY: rect.top + 200, bubbles: true, cancelable: true }))
      stamps.push(await wait())
    }
    const intervals = stamps.slice(1).map((s, i) => s - stamps[i]!)
    const frameInterval = percentile(intervals, 50)
    const frameP95 = percentile(intervals, 95)
    const dropped = intervals.filter(d => d > frameInterval * 1.5).length / Math.max(1, intervals.length)
    const nodes = frameDoc ? layers.size : 0
    const hoverP95 = percentile(hover, 95)
    setResult({
      nodes, hoverP50: percentile(hover, 50), hoverP95, frameInterval, frameP95, dropped,
      pass: nodes >= 500 && hoverP95 <= 4 && frameP95 <= frameInterval * 1.5 && dropped <= 0.05,
    })
    setRunning(false)
  }

  const fmt = (n: number) => `${n.toFixed(2)} ms`
  return (
    <div className="flex w-[1200px] flex-col gap-3">
      <div className="flex items-center gap-3">
        <button type="button" onClick={run} disabled={running} className="inline-flex h-control items-center rounded-md bg-raised px-3 text-label shadow-elev-1 state-overlay">
          {running ? 'Running…' : 'Run the bench'}
        </button>
        <span className="text-label text-secondary">{layers.size} layers in one sandboxed frame</span>
      </div>
      <div ref={host} data-workbench-bench="" className="h-[620px] overflow-hidden rounded-xl bg-paper shadow-elev-1">
        <Canvas frames={[frame]} css={CSS} width={1280} layers={layers} selectedId={selectedId} onSelect={setSelectedId} />
      </div>
      <div role="status" data-bench-result={result ? JSON.stringify(result) : ''} className="text-label">
        {result && (
          <table className="text-left">
            <tbody>
              <tr><th scope="row" className="pr-4 font-normal text-secondary">Nodes</th><td>{result.nodes} (gate ≥ 500)</td></tr>
              <tr><th scope="row" className="pr-4 font-normal text-secondary">Overlay per event</th><td>p50 {fmt(result.hoverP50)}, p95 {fmt(result.hoverP95)} (gate p95 ≤ 4 ms)</td></tr>
              <tr><th scope="row" className="pr-4 font-normal text-secondary">Frames while panning</th><td>interval {fmt(result.frameInterval)}, p95 {fmt(result.frameP95)}, {(result.dropped * 100).toFixed(1)}% long (gate p95 ≤ 1.5×, ≤ 5% long)</td></tr>
              <tr><th scope="row" className="pr-4 font-normal text-secondary">Result</th><td className="font-semibold">{result.pass ? 'Pass' : 'Fail'}</td></tr>
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

export const workbenchBenchComponents: ComponentEntry[] = [
  {
    id: 'workbench-bench',
    name: 'Canvas bench',
    category: 'Workbench',
    description: 'Spike 1 for Smith: 500 nodes on the real canvas, a hover sweep and a pan, judged against the gate',
    component: BenchDemo,
    layout: 'top',
    previewOverflow: 'visible',
    props: [{ name: 'cards', description: 'Cards on the page (each is two layers)', control: { type: 'number', min: 50, max: 1000, step: 50 }, defaultValue: 250 }],
    variants: [{ name: '500 layers', props: {} }, { name: '1,000 layers', props: { cards: 500 } }],
  },
]
