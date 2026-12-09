/**
 * @jest-environment node
 */
// Node, with jsdom windows of its own: one for the frame, one for the app that is its parent.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { JSDOM } from 'jsdom'

const SHIM = readFileSync(join(__dirname, 'shim.js'), 'utf8')

type Frame = {
  w: JSDOM['window'] & {
    ReactNativeWebView?: { postMessage: (m: string) => void; injectedObjectJson: () => string }
    _domRefProxy?: Record<string, (...a: unknown[]) => void>
  }
  host: JSDOM['window']
  sent: Array<[unknown, string]>
}

/** The shim in a frame whose parent is another window, as the app's page is to the srcdoc frame. */
function frame(name = ''): Frame {
  const host = new JSDOM('').window
  const sent: Array<[unknown, string]> = []
  host.postMessage = ((m: unknown, origin: string) => sent.push([m, origin])) as never
  const w = new JSDOM('', { runScripts: 'outside-only' }).window as Frame['w']
  Object.defineProperty(w, 'parent', { configurable: true, get: () => host })
  w.name = name
  w.eval(SHIM)
  return { w, host, sent }
}

const fromHost = (f: Frame, data: unknown) =>
  f.w.dispatchEvent(new f.w.MessageEvent('message', { data, source: f.host as never }))

describe('the chart frame shim', () => {
  it("posts the page's messages to the app, as strings, to any origin (the frame's is null)", () => {
    const f = frame()
    f.w.ReactNativeWebView?.postMessage('{"type":"$$dom_ready","data":null}')
    expect(f.sent).toEqual([['{"type":"$$dom_ready","data":null}', '*']])
  })

  it('gives the page its host OS and first props from the frame name', () => {
    const json = JSON.stringify({
      EXPO_DOM_HOST_OS: 'web',
      initialProps: { names: ['bridge'], props: {} },
    })
    expect(frame(json).w.ReactNativeWebView?.injectedObjectJson()).toBe(json)
  })

  it("raises the frame's devicePixelRatio to the app's, so the chart draws at the screen's pixels", () => {
    expect(frame(JSON.stringify({ pixelRatio: 2 })).w.devicePixelRatio).toBe(2)
    expect(frame(JSON.stringify({ pixelRatio: 0.5 })).w.devicePixelRatio).toBe(1)
    expect(frame(JSON.stringify({ pixelRatio: 'x' })).w.devicePixelRatio).toBe(1)
    expect(frame('not json').w.devicePixelRatio).toBe(1)
  })

  it("turns the app's event into the page's $$dom_event", () => {
    const f = frame()
    const heard: unknown[] = []
    f.w.addEventListener('$$dom_event', (e) => heard.push((e as CustomEvent).detail))
    fromHost(f, {
      event: { type: '$$props', data: { names: ['bridge'], props: { scheme: 'dark' } } },
    })
    expect(heard).toEqual([
      { type: '$$props', data: { names: ['bridge'], props: { scheme: 'dark' } } },
    ])
  })

  it("turns the app's call into a call of the page's ref", () => {
    const f = frame()
    const got: unknown[] = []
    f.w._domRefProxy = { deliver: (batch) => got.push(batch) }
    fromHost(f, { call: 'deliver', args: [[{ kind: 'grid.init' }]] })
    expect(got).toEqual([[{ kind: 'grid.init' }]])
  })

  it('ignores a message from any window but the app, and a call the ref does not answer', () => {
    const f = frame()
    const heard: unknown[] = []
    f.w.addEventListener('$$dom_event', () => heard.push(1))
    f.w._domRefProxy = { deliver: () => heard.push(2) }
    f.w.dispatchEvent(
      new f.w.MessageEvent('message', { data: { event: {} }, source: f.w as never }),
    )
    f.w.dispatchEvent(new f.w.MessageEvent('message', { data: { call: 'deliver', args: [] } }))
    fromHost(f, { call: 'nothing', args: [] })
    fromHost(f, 'a string')
    fromHost(f, null)
    expect(heard).toEqual([])
  })
})

describe("the chart frame shim, for the chart library's CSS on Chromium 85", () => {
  // A mutation observer's callback runs after the script that changed the page, as a microtask
  const settle = () => new Promise((r) => setTimeout(r, 0))
  const style = (f: Frame, css: string) => {
    const el = f.w.document.createElement('style')
    el.textContent = css
    f.w.document.head.append(el)
    return el
  }

  it('writes :is() as :-webkit-any(), so a maximized pane fills the grid (M70B, 10 Dec)', async () => {
    const f = frame()
    const el = style(
      f,
      '.oac-grid:is([data-compact="true"], [data-maximized="true"]) .oac-grid__cell { grid-area: 1 / 1 / 2 / 2 !important; }',
    )
    await settle()
    expect(el.textContent).toBe(
      '.oac-grid:-webkit-any([data-compact="true"], [data-maximized="true"]) .oac-grid__cell { grid-area: 1 / 1 / 2 / 2 !important; }',
    )
  })

  it('writes inset as its four sides, from one to four values, !important kept', async () => {
    const f = frame()
    const el = style(
      f,
      [
        '.a { position: absolute; inset: 0; z-index: 30; }',
        '.b::before { inset: 0 -3px; }',
        '.c{position:absolute;inset:-3px 0}',
        '.d { inset: 1px 2px 3px; }',
        '.e { inset: 1px 2px 3px 4px !important; }',
      ].join('\n'),
    )
    await settle()
    expect(el.textContent).toBe(
      [
        '.a { position: absolute; top: 0; right: 0; bottom: 0; left: 0; z-index: 30; }',
        '.b::before { top: 0; right: -3px; bottom: 0; left: -3px; }',
        '.c{position:absolute;top: -3px; right: 0; bottom: -3px; left: 0}',
        '.d { top: 1px; right: 2px; bottom: 3px; left: 2px; }',
        '.e { top: 1px !important; right: 2px !important; bottom: 3px !important; left: 4px !important; }',
      ].join('\n'),
    )
  })

  it('leaves alone what is not the inset property, and a value it cannot split', async () => {
    const f = frame()
    const css = [
      '.a { box-shadow: inset 0 1px #000; }',
      '.b { bottom: env(safe-area-inset-bottom); --oac-inset: 4px; inset-inline: 0; }',
      '.c { inset: calc(1px + 2px); }',
    ].join('\n')
    const el = style(f, css)
    await settle()
    expect(el.textContent).toBe(css)
  })

  it('rewrites a stylesheet the library fills again later', async () => {
    const f = frame()
    const el = style(f, '.a { color: red; }')
    await settle()
    el.textContent = '.a:is(.b) { inset: 0; }'
    await settle()
    expect(el.textContent).toBe('.a:-webkit-any(.b) { top: 0; right: 0; bottom: 0; left: 0; }')
  })
})
