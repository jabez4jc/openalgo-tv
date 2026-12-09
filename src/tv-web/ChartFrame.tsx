// The chart page on Tizen (Tizen design D4; T2 plan, task 2): GridDom on web. On Android, Expo's
// wrapper (expo/src/dom/webview-wrapper.tsx) runs the page in a WebView; here the page runs in a
// sandboxed srcdoc frame (an opaque origin: no reach into the app, its storage or its token) and
// this host does what the wrapper does, over postMessage: the props on the page's ready and on
// every change, the names the page's ref answers, and each `bridge` call answered. The frame's shim
// (./frame/shim.js) turns what is posted here into the calls the wrapper would inject. The page's
// document is `window.OA_CHART_FRAME`, which the Tizen build's chart-frame.js sets; a web export
// without it shows nothing, and the chart screen keeps its cover.
import {
  type CSSProperties,
  forwardRef,
  type Ref,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react'
import type { DomEntryProps, DomHandle, GridDomProps, JSONValue } from '~/dom/bridge/protocol'

const REFUSED = { message: 'Refused by the app' }

type FromPage = { type?: unknown; data?: unknown }
type Action = { uid?: unknown; actionId?: unknown; args?: unknown }

const STYLE: CSSProperties = {
  flex: 1,
  minHeight: 0,
  width: '100%',
  border: 0,
  display: 'block',
  background: 'transparent',
}

type Frame = RefObject<HTMLIFrameElement | null>

const post = (frame: Frame, data: unknown) => frame.current?.contentWindow?.postMessage(data, '*')
const sendProps = (frame: Frame, json: string) =>
  post(frame, { event: { type: '$$props', data: { names: ['bridge'], props: JSON.parse(json) } } })

/** Device pixels per CSS px on the app's page, the viewport's zoom included. The TV's 960-wide
 *  viewport zooms the page 2x on its 1920 screen, which the frame's own devicePixelRatio does not
 *  count (measured in Chrome, 9 Dec): the frame's shim raises its ratio to this, so the chart draws
 *  at the screen's pixels and not at half. */
const pagePixels = () => (window.devicePixelRatio || 1) * (window.visualViewport?.scale ?? 1)

function parse(data: unknown): FromPage | null {
  if (typeof data !== 'string') return null
  try {
    const m: unknown = JSON.parse(data)
    return m !== null && typeof m === 'object' ? (m as FromPage) : null
  } catch {
    return null
  }
}

export const ChartFrame = forwardRef(function ChartFrame(
  { bridge, dom: _dom, ...props }: GridDomProps & DomEntryProps,
  ref: Ref<DomHandle>,
) {
  const frame = useRef<HTMLIFrameElement>(null)
  const names = useRef<string[]>([])
  const json = JSON.stringify(props)
  const latest = useRef(json)
  latest.current = json
  const call = useRef(bridge)
  call.current = bridge
  const [first] = useState(() =>
    JSON.stringify({
      EXPO_DOM_HOST_OS: 'web',
      pixelRatio: pagePixels(),
      initialProps: { names: ['bridge'], props: JSON.parse(json) },
    }),
  )

  // Expo's wrapper fills the ref once, while it is null, with a proxy that answers only the names
  // the page registered: DomHost's outbox waits until the page can take a delivery.
  if (ref !== null && typeof ref === 'object' && ref.current === null) {
    ;(ref as { current: DomHandle | null }).current = new Proxy({} as DomHandle, {
      get: (_, name) =>
        typeof name === 'string' && names.current.includes(name)
          ? (...args: unknown[]) => post(frame, { call: name, args })
          : undefined,
    })
  }

  useEffect(() => {
    sendProps(frame, json)
  }, [json])

  useEffect(() => {
    const answer = (uid: unknown, actionId: unknown, out: object) =>
      post(frame, { event: { type: '$$native_action_result', data: { uid, actionId, ...out } } })
    const onMessage = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return
      const m = parse(e.data)
      if (m === null) return
      if (m.type === '$$dom_ready') sendProps(frame, latest.current)
      else if (m.type === '$$register_dom_imperative_handle_props') {
        names.current = Array.isArray(m.data) ? m.data.filter((n) => typeof n === 'string') : []
      } else if (m.type === '$$native_action') {
        const { uid, actionId, args } = (m.data ?? {}) as Action
        if (actionId !== 'bridge') return answer(uid, actionId, { error: REFUSED })
        const msg = (Array.isArray(args) ? args[0] : null) as JSONValue
        // DomHost's bridge answers a refusal rather than throw; a throw still never reaches the page
        Promise.resolve()
          .then(() => call.current(msg))
          .then(
            (result) => answer(uid, actionId, { result }),
            () => answer(uid, actionId, { error: REFUSED }),
          )
      }
    }
    // The remote's keys go to the app's document: focus that lands in the frame goes back
    let had: Element | null = null
    const onFocusIn = (e: FocusEvent) => {
      if (e.target !== frame.current) had = e.target as Element
      else if (had instanceof HTMLElement) had.focus()
      else frame.current?.blur()
    }
    window.addEventListener('message', onMessage)
    document.addEventListener('focusin', onFocusIn)
    return () => {
      window.removeEventListener('message', onMessage)
      document.removeEventListener('focusin', onFocusIn)
    }
  }, [])

  const html = (globalThis as { OA_CHART_FRAME?: string }).OA_CHART_FRAME
  if (typeof html !== 'string') return null
  return (
    <iframe
      ref={frame}
      title="chart"
      name={first}
      sandbox="allow-scripts"
      srcDoc={html}
      tabIndex={-1}
      style={STYLE}
    />
  )
})
