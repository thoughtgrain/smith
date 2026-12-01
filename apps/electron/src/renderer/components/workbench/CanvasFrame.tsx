/**
 * One canvas frame: an opaque sandboxed iframe (`allow-scripts`, never `allow-same-origin`) whose
 * srcdoc carries the frame's markup, the project's CSS and the canvas runtime with this load's
 * nonce. The same trust model as Pages' PageFrame: a message counts only when it comes from this
 * iframe's window, from the opaque origin, on workbench-canvas/v1, with this nonce, and parses.
 *
 * The iframe never gets pointer events; the canvas overlay hit-tests the boxes it reports. It's
 * hidden from assistive tech too, because the Layers tree is the accessible view of the same
 * layers, and two copies would read twice.
 */

import * as React from 'react'
import {
  buildSrcdoc, createNonce, hostMessage, parseFrameMessage, type HostToFrame, type NodeBox,
} from '@craft-agent/workbench/canvas'

export interface FrameLayout {
  nodes: NodeBox[]
  width: number
  height: number
}

export interface CanvasFrameHandle {
  send: (message: HostToFrame) => void
}

interface Props {
  rootId: string
  body: string
  css: string
  width: number
  /** Height the frame takes until it reports its own */
  minHeight: number
  onLayout: (rootId: string, layout: FrameLayout) => void
  onError?: (rootId: string, message: string) => void
}

export const CanvasFrame = React.forwardRef<CanvasFrameHandle, Props>(function CanvasFrame(
  { rootId, body, css, width, minHeight, onLayout, onError },
  ref,
) {
  const iframe = React.useRef<HTMLIFrameElement>(null)
  // A new nonce for every new document: a message from an earlier load can't pass for this one
  const nonce = React.useMemo(() => createNonce(), [body, css])
  const srcdoc = React.useMemo(() => buildSrcdoc({ body, css }, nonce), [body, css, nonce])
  const [height, setHeight] = React.useState(minHeight)

  React.useImperativeHandle(ref, () => ({
    send: (message: HostToFrame) => {
      iframe.current?.contentWindow?.postMessage(hostMessage(message, nonce), '*')
    },
  }), [nonce])

  React.useEffect(() => {
    const listener = (event: MessageEvent) => {
      if (event.source !== iframe.current?.contentWindow || event.origin !== 'null') return
      const msg = parseFrameMessage(event.data, nonce)
      if (!msg) return
      if (msg.type === 'layout') {
        setHeight(Math.max(minHeight, Math.ceil(msg.height)))
        onLayout(rootId, { nodes: msg.nodes, width: msg.width, height: msg.height })
      } else {
        onError?.(rootId, msg.message)
      }
    }
    window.addEventListener('message', listener)
    return () => window.removeEventListener('message', listener)
  }, [nonce, rootId, minHeight, onLayout, onError])

  // A width change reflows the frame; ask for fresh boxes
  React.useEffect(() => {
    iframe.current?.contentWindow?.postMessage(hostMessage({ type: 'measure' }, nonce), '*')
  }, [width, nonce])

  return (
    <iframe
      ref={iframe}
      title=""
      aria-hidden="true"
      tabIndex={-1}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      srcDoc={srcdoc}
      className="pointer-events-none block border-0 bg-white"
      style={{ width, height }}
    />
  )
})
