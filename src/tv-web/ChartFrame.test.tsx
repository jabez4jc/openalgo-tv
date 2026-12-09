import { act, createRef, type ReactNode } from 'react'
import type { DomHandle, JSONValue } from '~/dom/bridge/protocol'
import { ChartFrame } from './ChartFrame'

// The app has no @types/react-dom: the call this file makes, typed here.
type Root = { render(node: ReactNode): void; unmount(): void }
const { createRoot } = require('react-dom/client') as { createRoot(container: Element): Root }

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const HTML = '<!DOCTYPE html><html><body>chart</body></html>'
const g = globalThis as { OA_CHART_FRAME?: string }

let root: Root
let container: HTMLElement
beforeEach(() => {
  g.OA_CHART_FRAME = HTML
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  delete g.OA_CHART_FRAME
})

const show = (node: ReactNode) => act(async () => root.render(node))
const frameOf = () => container.querySelector('iframe') as HTMLIFrameElement

/** What the app posts to its frame's window. */
function posted(frame: HTMLIFrameElement): Array<[unknown, string]> {
  const sent: Array<[unknown, string]> = []
  ;(frame.contentWindow as Window).postMessage = ((m: unknown, o: string) =>
    sent.push([m, o])) as never
  return sent
}

/** The page posting `type` and `data` from `source` (its frame's window unless named). */
const fromPage = (frame: HTMLIFrameElement, type: string, data: unknown, source?: unknown) =>
  act(async () => {
    window.dispatchEvent(
      new MessageEvent('message', {
        data: JSON.stringify({ type, data }),
        source: (source ?? frame.contentWindow) as never,
      }),
    )
  })

const noBridge = async () => null

test('a web export with no frame document shows nothing', async () => {
  delete g.OA_CHART_FRAME
  await show(<ChartFrame scheme="dark" bridge={noBridge} />)
  expect(container.innerHTML).toBe('')
})

test('the page runs in a sandboxed frame that takes no focus, with its first props in its name', async () => {
  await show(<ChartFrame scheme="dark" bridge={noBridge} />)
  const frame = frameOf()
  expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
  expect(frame.getAttribute('srcdoc')).toBe(HTML)
  expect(frame.tabIndex).toBe(-1)
  expect(JSON.parse(frame.name)).toEqual({
    EXPO_DOM_HOST_OS: 'web',
    pixelRatio: 1,
    initialProps: { names: ['bridge'], props: { scheme: 'dark' } },
  })
})

// The TV's 960-wide viewport zooms the app's page 2x on its 1920 screen; the frame's own
// devicePixelRatio stays 1 (measured in Chrome, 9 Dec), so the chart would draw at half.
test("the frame's name carries the app's device pixels per CSS px, zoom included", async () => {
  const w = window as { visualViewport: unknown }
  const own = w.visualViewport
  w.visualViewport = { scale: 2 }
  try {
    await show(<ChartFrame scheme="dark" bridge={noBridge} />)
    expect(JSON.parse(frameOf().name).pixelRatio).toBe(2)
  } finally {
    w.visualViewport = own
  }
})

test('the page gets its props when it says it is ready, and again when they change', async () => {
  await show(<ChartFrame scheme="dark" bridge={noBridge} />)
  const sent = posted(frameOf())
  await fromPage(frameOf(), '$$dom_ready', null)
  await show(<ChartFrame scheme="light" bridge={noBridge} />)
  expect(sent).toEqual([
    [{ event: { type: '$$props', data: { names: ['bridge'], props: { scheme: 'dark' } } } }, '*'],
    [{ event: { type: '$$props', data: { names: ['bridge'], props: { scheme: 'light' } } } }, '*'],
  ])
})

test("the ref answers the names the page registered, and calls the page's ref", async () => {
  const ref = createRef<DomHandle>()
  await show(<ChartFrame scheme="dark" bridge={noBridge} ref={ref} />)
  const sent = posted(frameOf())
  expect(typeof ref.current?.deliver).toBe('undefined')
  await fromPage(frameOf(), '$$register_dom_imperative_handle_props', ['deliver'])
  ref.current?.deliver([{ kind: 'grid.init' }])
  expect(sent).toEqual([[{ call: 'deliver', args: [[{ kind: 'grid.init' }]] }, '*']])
})

test("a bridge call from the page gets the app's answer", async () => {
  const calls: JSONValue[] = []
  const bridge = async (m: JSONValue) => {
    calls.push(m)
    return { status: 202, body: null }
  }
  await show(<ChartFrame scheme="dark" bridge={bridge} />)
  const sent = posted(frameOf())
  await fromPage(frameOf(), '$$native_action', {
    uid: 'u1',
    actionId: 'bridge',
    args: [{ v: 1, kind: 'event', name: 'loaded' }],
  })
  expect(calls).toEqual([{ v: 1, kind: 'event', name: 'loaded' }])
  expect(sent).toEqual([
    [
      {
        event: {
          type: '$$native_action_result',
          data: { uid: 'u1', actionId: 'bridge', result: { status: 202, body: null } },
        },
      },
      '*',
    ],
  ])
})

test('a call of anything but the bridge is refused, and the bridge never throws to the page', async () => {
  const bridge = async () => {
    throw new Error('token 123')
  }
  await show(<ChartFrame scheme="dark" bridge={bridge} />)
  const sent = posted(frameOf())
  await fromPage(frameOf(), '$$native_action', { uid: 'a', actionId: 'other', args: [] })
  await fromPage(frameOf(), '$$native_action', { uid: 'b', actionId: 'bridge', args: [{}] })
  const results = sent.map(([m]) => (m as { event: { data: unknown } }).event.data)
  expect(results).toEqual([
    { uid: 'a', actionId: 'other', error: { message: 'Refused by the app' } },
    { uid: 'b', actionId: 'bridge', error: { message: 'Refused by the app' } },
  ])
})

test('a message from any window but the frame, or one that is not JSON, is ignored', async () => {
  const calls: unknown[] = []
  await show(<ChartFrame scheme="dark" bridge={async (m) => calls.push(m)} />)
  const sent = posted(frameOf())
  const action = { uid: 'u', actionId: 'bridge', args: [{}] }
  await fromPage(frameOf(), '$$native_action', action, window)
  await act(async () => {
    window.dispatchEvent(
      new MessageEvent('message', { data: '{not json', source: frameOf().contentWindow as never }),
    )
  })
  expect(calls).toEqual([])
  expect(sent).toEqual([])
})

test('focus that lands in the frame goes back to the element that had it', async () => {
  await show(
    <>
      <button type="button" data-testid="before" />
      <ChartFrame scheme="dark" bridge={noBridge} />
    </>,
  )
  const before = container.querySelector('[data-testid="before"]') as HTMLElement
  before.focus()
  await act(async () => frameOf().focus())
  expect(document.activeElement).toBe(before)
})
