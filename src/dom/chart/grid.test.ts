// The grid page (TV design 6.1, 7; plan decision 1): openalgo-charts' createChartGrid in one Expo
// DOM page, built from `grid.init`. The "dom" project runs this in jsdom, built for web, so the
// 'use dom' body is the page's own code; testCanvas.ts stands in for the canvas the WebView has.
// Native's side of the bridge is the test's: it answers history with three closed candles, the
// OpenScript source by its hash, and every socket message as accepted.
import {
  type Bar,
  Chart,
  DataLoadingController,
  getIndicator,
  OpenAlgoWsFeed,
  PriceLine,
  registerIndicator,
} from 'openalgo-charts'
import * as widgetModule from 'openalgo-charts/widget'
import { type ChartGrid, type ChartGridCell, chartTypeChoices } from 'openalgo-charts/widget'
import { act, createElement, type ReactElement } from 'react'
import {
  CHART_NATIVE_PATHS,
  type DomReply,
  type DomToNative,
  FEED_OPEN,
  GRID_TOPICS,
  type GridInit,
  type GridReady,
  type JSONValue,
  MAX_SNAPSHOT_CHARS,
  NATIVE_KEY,
  type PaneInfo,
} from '~/dom/bridge/protocol'
import { tokens } from '~/ui/tokens'
import { textWidthAtMost } from '../../../test/helpers/textWidth'
import { isGridCommand } from './commands'
import GridDom from './GridDom'
import * as gridOptionsModule from './gridOptions'
import { gridOptions, LOADING } from './gridOptions'
import { DOM_BUNDLE } from './marker'
import { LEGEND_TOP, legendRow, STUDY_PANE_MIN } from './paneFit'
import * as sessionsModule from './sessions'
import { stubCanvas } from './testCanvas'
import {
  filesAnswer,
  fixtureGridInit,
  fixtureProjection,
  INTERVALS,
  NSE,
  SYNC,
  serveRuntime,
} from './testSync'
import { chartTheme } from './theme'

type Obj = Record<string, unknown>
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const utc = (iso: string) => Date.parse(iso) / 1000
/** Friday 27 November 2026, 10:30 IST. */
const FRIDAY_1030 = utc('2026-11-27T05:00:00Z')

/**
 * The page's clock, at any hour the suite runs: the real one, moved to an instant the test names
 * (a tick outside its market's session makes no candle). Every test starts on Tuesday 1 December
 * 2026 at 10:30 IST, with NSE open; time still passes as it does.
 */
const realNow = Date.now
let clockOffset = 0
function setClock(iso: string) {
  clockOffset = Date.parse(iso) - realNow()
}
/** Tuesday 1 December 2026, 10:30 IST: NSE is in session. */
const IN_SESSION = '2026-12-01T05:00:00Z'
/** Tuesday 1 December 2026, 08:25 IST: the owner's TV, before the open. */
const PRE_OPEN = '2026-12-01T02:55:00Z'

const ACCEPTED: DomReply = { status: 202, body: null }
const ok = (data: JSONValue): DomReply => ({ status: 200, body: { status: 'success', data } })

/** Three closed 5-minute candles ending one bar before now. */
function recentBars(): JSONValue {
  const last = Math.floor(Date.now() / 300_000) * 300 - 300
  return [2, 1, 0].map((k) => {
    const t = last - 300 * k
    return { timestamp: t, open: 100 + k, high: 102 + k, low: 99 + k, close: 101 + k, volume: 10 }
  })
}

// The app has no @types/react-dom: the call this file makes, typed here.
const { createRoot } = require('react-dom/client') as {
  createRoot(container: Element): { render(node: ReactElement): void; unmount(): void }
}

type Answer = (m: DomToNative) => DomReply | Promise<DomReply> | undefined
type Win = typeof window & {
  ReactNativeWebView?: { postMessage: jest.Mock }
  _domRefProxy?: { deliver?: unknown }
  IS_REACT_ACT_ENVIRONMENT?: boolean
}
const win = window as Win

const isHistory = (m: DomToNative) => m.kind === 'request' && m.path === '/api/v1/history'
const historyOf = (m: DomToNative) =>
  (m.kind === 'request' ? m.body : null) as { symbol?: string; interval?: string } | null

/** Native as the gateway answers the page: history, the fixture's script, facts, the socket. */
function standard(m: DomToNative): DomReply {
  if (m.kind === 'request' && m.path === CHART_NATIVE_PATHS.instrument) {
    return ok({
      status: 'success',
      instrument: { hasVolume: true, exchange: 'NSE', timezone: 'Asia/Kolkata' },
    } as never)
  }
  const file = filesAnswer(m)
  if (file) return file
  if (m.kind === 'request') return ok(isHistory(m) ? recentBars() : [])
  return ACCEPTED
}

/** Runs `code` as expo's wrapper does with injectJavaScript: a script in the page. */
function inject(code: string) {
  const script = document.createElement('script')
  script.textContent = code
  document.body.append(script)
  script.remove()
}

const mounted: Array<() => Promise<void>> = []
let grids: jest.SpyInstance
/** The grid the page built last. */
function builtGrid(): ChartGrid {
  const made = grids.mock.results.at(-1)
  if (made?.type !== 'return') throw new Error('the page built no grid')
  return made.value as ChartGrid
}

async function mountGrid(o: { answer?: Answer; scheme?: 'dark' | 'light' } = {}) {
  const sent: DomToNative[] = []
  const atLoaded: { handle: boolean; registered: boolean }[] = []
  const bridge = async (m: JSONValue): Promise<JSONValue> => {
    const msg = m as DomToNative
    sent.push(msg)
    if (msg.kind === 'event' && msg.name === 'loaded') {
      atLoaded.push({
        handle: typeof win._domRefProxy?.deliver === 'function',
        registered: (win.ReactNativeWebView?.postMessage.mock.calls.length ?? 0) > 0,
      })
    }
    return (await o.answer?.(msg)) ?? standard(msg)
  }
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const render = (scheme: 'dark' | 'light') =>
    act(async () => {
      root.render(createElement(GridDom, { scheme, bridge }))
    })
  await render(o.scheme ?? 'dark')
  let gone = false
  const unmount = async () => {
    if (gone) return
    gone = true
    await act(async () => root.unmount())
    container.remove()
  }
  mounted.push(unmount)
  const events = () => sent.flatMap((m) => (m.kind === 'event' ? [m] : []))
  const ready = () => events().find((e) => e.name === 'ready') as { info: GridReady } | undefined
  return {
    container,
    sent,
    atLoaded,
    events,
    ready,
    info: () => ready()?.info as GridReady,
    errors: () => events().flatMap((e) => (e.name === 'error' ? [e.message] : [])),
    /** The errors that say the first load failed, the one kind native ends the page on. */
    loadErrors: () =>
      events().flatMap((e) => (e.name === 'error' && e.load === true ? [e.message] : [])),
    paneEvents: () => events().flatMap((e) => (e.name === 'pane' ? [e.pane] : [])),
    push: (topic: string, payload: JSONValue) =>
      inject(`window._domRefProxy.deliver(${JSON.stringify([{ kind: 'push', topic, payload }])})`),
    /** Native's side of the page's socket: its open, then each frame, as the emulation sends them. */
    socket: (sid: number, ...frames: object[]) =>
      inject(
        `window._domRefProxy.deliver(${JSON.stringify(
          frames.map((f) =>
            'event' in f && f.event === 'open'
              ? { kind: 'socket', sid, event: 'open' }
              : { kind: 'socket', sid, event: 'message', data: JSON.stringify(f) },
          ),
        )})`,
      ),
    /** The grid this page built. */
    grid: builtGrid,
    cell: (id: string) =>
      builtGrid()
        .cells()
        .find((c) => c.id === id) as ChartGridCell,
    rerender: render,
    unmount,
  }
}

async function waitFor(check: () => unknown, ms = 8000): Promise<void> {
  const until = Date.now() + ms
  while (!check()) {
    if (Date.now() > until) throw new Error('waitFor timed out')
    await act(() => new Promise((r) => setTimeout(r, 10)))
  }
}
const settle = (ms = 50) => act(() => new Promise((r) => setTimeout(r, ms)))

let restoreCanvas: () => void
beforeAll(() => {
  restoreCanvas = stubCanvas()
  win.IS_REACT_ACT_ENVIRONMENT = true
})
afterAll(() => restoreCanvas())
beforeEach(() => {
  // The page runs inside the WebView: expo's hook takes its native path, which registers the
  // handle with this bridge from an effect.
  win.ReactNativeWebView = { postMessage: jest.fn() }
  // An enforcing browser refuses the CSP probe's image with a violation.
  jest.spyOn(HTMLImageElement.prototype, 'src', 'set').mockImplementation(() => {
    queueMicrotask(() =>
      document.dispatchEvent(new Event('securitypolicyviolation', { bubbles: true })),
    )
  })
  serveRuntime()
  grids = jest.spyOn(widgetModule, 'createChartGrid')
  setClock(IN_SESSION)
  jest.spyOn(Date, 'now').mockImplementation(() => realNow() + clockOffset)
})
afterEach(async () => {
  for (const unmount of mounted.splice(0)) await unmount()
  jest.restoreAllMocks()
  delete win.ReactNativeWebView
  delete win._domRefProxy
})

const studiesOf = (p: PaneInfo | undefined) => p?.studies.map((s) => s.indicatorId)

test("grid options: each pane's loading, none of the widget's own chrome, nothing saved", () => {
  const feed = () => ({ getBars: async () => [] })
  const o = gridOptions(fixtureGridInit(), { scheme: 'dark', feed })
  expect(LOADING).toEqual({
    pollIntervalMs: 30_000,
    refreshOnBarClose: true,
    refreshOnGap: true,
    refreshWindowBars: 5,
    pageSize: 500,
    maxEmptyPages: 4,
    // TV design 6.3: each pane holds at most 10,000 bars and loads 500 at a time
    maxBars: 10_000,
    timeoutMs: 30_000,
  })
  expect(Object.isFrozen(LOADING)).toBe(true)
  expect(o).toMatchObject({
    // the grid's: no bar over or under the charts, never one chart at a time for width
    toolbar: false,
    bottombar: false,
    compactWidth: 0,
    // each cell's
    topbar: false,
    rail: false,
    indicators: false,
    panels: false,
    typingNavigation: false,
    shortcutsEditor: false,
    fullscreen: false,
    drawingToolbar: false,
    eventDetails: false,
    statusline: true,
    mobile: 'never',
    loading: LOADING,
    lookbackBars: 500,
    drawingScope: 'instrument',
    // the fallback desk
    symbol: 'NIFTY',
    exchange: 'NSE_INDEX',
    intervals: INTERVALS,
    interval: '5m',
    locale: 'en-IN',
    sessionShading: true,
    theme: chartTheme('dark'),
  })
  expect(o.feed).toBe(feed)
  expect(o).not.toHaveProperty('persist')
  expect(o).not.toHaveProperty('storage')
  expect(
    o.sessionCalendar({ symbol: 'NIFTY', exchange: 'NSE_INDEX' })?.sessionFrom(FRIDAY_1030)?.date,
  ).toBe('2026-11-27')
})

test('posts loaded after its handle registers and marks its bundle', async () => {
  const page = await mountGrid()
  expect(page.events().map((e) => e.name)).toEqual(['loaded'])
  expect(page.atLoaded).toEqual([{ handle: true, registered: true }])
  expect(document.title).toBe(DOM_BUNDLE)
  expect(DOM_BUNDLE).toBe('oa-dom:chart')
  // the prelude ran first: the policy is in force and the literal is on the page
  expect(document.documentElement.dataset.oaPrelude).toBe('oa-prelude:csp+env')
})

// Ruling M2-R7: a web layout that fits keeps the web's active pane (TV design 7); the shared
// example's is p1.
test("a grid.init with the shared example builds its cells in the web's slots, active p1; ready lists every pane `ready` with bars, `indicators >= 113`, and a catalog with every chart type", async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  const grid = page.grid()
  expect(grid.layout()).toMatchObject({ rows: 1, columns: 2, columnWeights: [1, 1] })
  expect(grid.cells().map((c) => [c.id, c.row, c.column])).toEqual([
    ['p0', 0, 0],
    ['p1', 0, 1],
  ])
  const info = page.info()
  expect(info.active).toBe('p1')
  expect(grid.active().id).toBe('p1')
  expect(info.panes).toEqual([
    {
      id: 'p0',
      symbol: 'NIFTY',
      exchange: 'NSE_INDEX',
      interval: '5m',
      chartType: 'candlestick',
      // each study with the settings the TV can change (task 9a)
      studies: [
        {
          instanceId: 'i2',
          indicatorId: 'rsi',
          name: getIndicator('rsi').name,
          inputs: expect.any(Array),
        },
        {
          instanceId: 'i3',
          indicatorId: 'openscript:rsi_div',
          name: getIndicator('openscript:rsi_div').name,
          inputs: expect.any(Array),
        },
      ],
      status: 'ready',
    },
    {
      id: 'p1',
      symbol: 'INFY',
      exchange: 'NSE',
      interval: '15m',
      chartType: 'line',
      studies: [
        {
          instanceId: 'j1',
          indicatorId: 'sma',
          name: getIndicator('sma').name,
          inputs: expect.arrayContaining([
            expect.objectContaining({ key: 'length', kind: 'number', value: 50 }),
          ]),
        },
      ],
      status: 'ready',
    },
  ])
  // every built-in and the trader's OpenScript study
  expect(info.indicators).toBeGreaterThanOrEqual(113)
  expect(info.indicators).toBe(114)
  expect(info.csp).toBe(true)
  expect(info.customJs).toBe('off')
  expect(info.catalog.chartTypes.map((t) => t.id)).toEqual(chartTypeChoices())
  expect(info.catalog.chartTypes).toContainEqual({ id: 'candlestick', name: 'Candles' })
  expect(info.catalog.studies).toHaveLength(114)
  expect(info.catalog.studies).toContainEqual({
    id: 'openscript:rsi_div',
    name: getIndicator('openscript:rsi_div').name,
    category: 'OpenScript',
  })
  // each pane loaded its own instrument at its own interval, once
  expect(
    page.sent.filter(isHistory).map((m) => [historyOf(m)?.symbol, historyOf(m)?.interval]),
  ).toEqual(
    expect.arrayContaining([
      ['NIFTY', '5m'],
      ['INFY', '15m'],
    ]),
  )
  expect(page.sent.filter(isHistory)).toHaveLength(2)
  expect(page.errors()).toEqual([])
  expect(document.querySelectorAll('.oac-toast')).toHaveLength(0)
})

// Review Focus 2
test("an unknown study, `ema` in custom_ids and a comparison are left out of their pane only; `ready.dropped` names each with its pane (`unknown_study`, `custom_js_off`); the pane's other studies stay", async () => {
  const init = fixtureGridInit()
  const ws = clone(init.workspace) as Obj & { panes: Array<Obj & { chart: { indicators: Obj[] } }> }
  const p1 = ws.panes[1] as Obj & { chart: { indicators: Obj[] } }
  p1.chart.indicators.push({
    instanceId: 'j2',
    indicatorId: 'supertrend-x',
    paneIndex: 0,
    visible: true,
    settings: {},
  })
  p1.comparisons = [{ id: 'c1', symbol: 'TCS', exchange: 'NSE', visible: true }]
  // and, in the same pane, a chart type this build lacks and an interval the server dropped
  p1.chartType = 'hyper-candle'
  p1.interval = '2h'
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, { ...init, workspace: ws } as unknown as JSONValue)
  await waitFor(page.ready)
  const info = page.info()
  expect(info.dropped).toEqual([
    { pane: 'p0', id: 'ema', reason: 'custom_js_off', file: 'my_ema.js' },
    { pane: 'p0', id: 'vwap_bands', reason: 'custom_js_off', file: 'vwap_bands.js' },
    { pane: 'p0', id: 'oi_feed', reason: 'custom_js_off', file: 'oi_feed.js' },
    { pane: 'p1', id: 'supertrend-x', reason: 'unknown_study' },
  ])
  const [p0Info, p1Info] = info.panes
  expect(studiesOf(p0Info)).toEqual(['rsi', 'openscript:rsi_div'])
  expect(studiesOf(p1Info)).toEqual(['sma'])
  expect(p1Info).toMatchObject({ symbol: 'INFY', chartType: 'candlestick', interval: '5m' })
  expect(p0Info).toMatchObject({ symbol: 'NIFTY', chartType: 'candlestick', interval: '5m' })
  expect(info.panes.map((p) => p.status)).toEqual(['ready', 'ready'])
  // the comparison is not drawn: the pane's chart has its own series only
  expect(
    page
      .grid()
      .getWorkspace()
      .panes.every((p) => p.comparisons.length === 0),
  ).toBe(true)
  expect(page.errors()).toEqual([])
})

test('a study the widget refuses is restored without it as `settings_mismatch`, and the other panes apply', async () => {
  // an OpenScript study with a session input: its descriptor refuses a session it cannot read
  registerIndicator({
    id: 'openscript:sessions',
    name: 'Sessions',
    placement: 'onchart',
    inputs: [{ key: 'session', type: 'session', label: 'Session', default: '0915-1530' }],
    plots: [{ key: 'v', type: 'line' }],
    calc: (bars: unknown[]) => ({ v: bars.map(() => null) }),
  } as never)
  const init = fixtureGridInit()
  const ws = clone(init.workspace) as Obj & { panes: Array<Obj & { chart: { indicators: Obj[] } }> }
  ws.panes[1]?.chart.indicators.push({
    instanceId: 'bad',
    indicatorId: 'openscript:sessions',
    paneIndex: 0,
    visible: true,
    settings: { session: 'not a session' },
  })
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, { ...init, workspace: ws } as unknown as JSONValue)
  await waitFor(page.ready)
  expect(page.info().dropped).toContainEqual({
    pane: 'p1',
    id: 'openscript:sessions',
    reason: 'settings_mismatch',
    detail: expect.stringMatching(/^Invalid study input "session"/),
  })
  expect(page.info().panes.map(studiesOf)).toEqual([['rsi', 'openscript:rsi_div'], ['sma']])
  expect(
    page
      .grid()
      .cells()
      .map((c) => c.widget.symbol()),
  ).toEqual(['NIFTY', 'INFY'])
  expect(document.querySelectorAll('.oac-toast')).toHaveLength(0)
})

test("the web's pane settings apply (vertical grid lines off) and an unknown key is ignored", async () => {
  const init = fixtureGridInit()
  // the shared example's p0 turns vertical grid lines off; p1 gets an unknown key beside a known one
  expect(init.settings).toEqual({ p0: { 'canvas.grid.vertLines': false } })
  // p0's chart state says so too: without it, only the settings can turn them off
  const ws = clone(init.workspace) as Obj & { panes: Array<Obj & { chart: Obj }> }
  delete ws.panes[0]?.chart.grid
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, {
    ...init,
    workspace: ws,
    settings: { ...init.settings, p1: { 'not.a.key': 1, 'canvas.grid.horzLines': false } },
  } as unknown as JSONValue)
  await waitFor(page.ready)
  expect(page.cell('p0').widget.chart.gridOptions()).toMatchObject({
    vertLines: false,
    horzLines: true,
  })
  expect(page.cell('p1').widget.chart.gridOptions()).toMatchObject({
    vertLines: true,
    horzLines: false,
  })
  expect(page.errors()).toEqual([])
})

test('a pane whose web chart settings the TV refuses in part is named in `ready.settingsRefused`; its other fields land', async () => {
  const init = fixtureGridInit()
  // the library refuses one field's write on p1 (horizontal grid lines off); p0's settings apply
  const real = Chart.prototype.setGridOptions
  jest.spyOn(Chart.prototype, 'setGridOptions').mockImplementation(function (
    this: Chart,
    o: Parameters<Chart['setGridOptions']>[0],
  ) {
    if (o.horzLines === false) throw new Error('refused')
    return real.call(this, o)
  })
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, {
    ...init,
    settings: {
      ...init.settings,
      p1: { 'canvas.grid.horzLines': false, 'canvas.grid.vertLines': false },
    },
  } as unknown as JSONValue)
  await waitFor(page.ready)
  expect(page.info().settingsRefused).toEqual(['p1'])
  expect(page.cell('p1').widget.chart.gridOptions()).toMatchObject({ vertLines: false })
  // a refused setting is not a load failure: no error, every pane ready
  expect(page.errors()).toEqual([])
  expect(page.info().panes.map((p) => p.status)).toEqual(['ready', 'ready'])
})

test('a grid whose settings all apply sends no `settingsRefused`', async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  expect(page.info()).not.toHaveProperty('settingsRefused')
})

test("a pane saved with widget.theme light still draws BUY green and SELL red in the TV's dark scheme", async () => {
  const init = fixtureGridInit()
  const ws = clone(init.workspace) as Obj & { panes: Array<Obj & { settings: Obj }> }
  // the active pane's theme is the one the library would give every chart
  for (const pane of ws.panes) pane.settings = { ...pane.settings, 'widget.theme': 'light' }
  const page = await mountGrid({ scheme: 'dark' })
  page.push(GRID_TOPICS.init, { ...init, workspace: ws } as unknown as JSONValue)
  await waitFor(page.ready)
  const trade = tokens.trade.dark
  for (const cell of page.grid().cells()) {
    expect([cell.id, cell.widget.chart.theme()]).toEqual([
      cell.id,
      expect.objectContaining({
        background: tokens.dark.background,
        upColor: trade.buy,
        downColor: trade.sell,
        wickUpColor: trade.buy,
        wickDownColor: trade.sell,
        buy: trade.buy,
        sell: trade.sell,
      }),
    ])
  }
  expect(trade.buy).toBe('#00a63e')
  expect(trade.sell).toBe('#e7000b')
  expect(page.grid().theme()).toBe('dark')
})

test('a new scheme restyles every cell, BUY green and SELL red in both', async () => {
  const page = await mountGrid({ scheme: 'dark' })
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  await page.rerender('light')
  for (const cell of page.grid().cells()) {
    expect(cell.widget.chart.theme()).toMatchObject({
      background: tokens.light.background,
      upColor: tokens.trade.light.buy,
      downColor: tokens.trade.light.sell,
    })
  }
})

test("p0 shows its NIFTY trendline, and `instrumentDrawings.document(NSE:INFY)` holds the web's INFY document", async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  const p0 = page.cell('p0').widget
  await waitFor(() => p0.draw.drawings().length > 0)
  expect(p0.draw.drawings().map((d) => [d.id, d.tool])).toEqual([['d1', 'trend-line']])
  // p0's other instruments: the web's documents for them, shown when p0 moves there
  const infy = p0.instrumentDrawings?.document({ exchange: 'NSE', symbol: 'INFY' })
  expect(infy?.drawings.map((d) => [d.id, d.tool, d.points[0]?.price])).toEqual([
    ['dshared', 'horizontal-line', 1520],
  ])
  const mm = p0.instrumentDrawings?.document({ exchange: 'NSE', symbol: 'M&M' })
  expect(mm?.drawings.map((d) => d.id)).toEqual(['d3'])
  // p1 shows its own INFY drawings, and keeps the web's NIFTY document for NIFTY
  const p1 = page.cell('p1').widget
  await waitFor(() => p1.draw.drawings().length > 0)
  expect(p1.draw.drawings().map((d) => d.id)).toEqual(expect.arrayContaining(['dshared', 'd7']))
  expect(
    p1.instrumentDrawings
      ?.document({ exchange: 'NSE_INDEX', symbol: 'NIFTY' })
      ?.drawings.map((d) => d.id),
  ).toEqual(['d1'])
  // the projection carried them as the web wrote them
  expect(fixtureProjection().drawings.p0?.map((d) => `${d.exchange}:${d.symbol}`)).toEqual([
    'NSE:INFY',
    'NSE:M&M',
  ])
})

test('source none opens one pane on NSE_INDEX:NIFTY at 5m', async () => {
  const page = await mountGrid()
  page.push(
    GRID_TOPICS.init,
    fixtureGridInit({
      source: 'none',
      workspace: null,
      settings: {},
      drawings: {},
      setup: null,
    }) as unknown as JSONValue,
  )
  await waitFor(page.ready)
  expect(page.grid().cells()).toHaveLength(1)
  const info = page.info()
  expect(info.panes).toEqual([
    {
      id: expect.any(String),
      symbol: 'NIFTY',
      exchange: 'NSE_INDEX',
      interval: '5m',
      chartType: 'candlestick',
      studies: [],
      status: 'ready',
    },
  ])
  expect(info.active).toBe(info.panes[0]?.id)
  // no setup: nothing left out, and no custom JavaScript check
  expect(info.dropped).toEqual([])
  expect(info).not.toHaveProperty('customJs')
  expect(page.sent.filter(isHistory).map(historyOf)).toEqual([
    expect.objectContaining({ symbol: 'NIFTY', exchange: 'NSE_INDEX', interval: '5m' }),
  ])
  // no OpenScript runtime was asked for
  expect(page.sent.some((m) => m.kind === 'request' && m.path.startsWith('/native/'))).toBe(false)
})

test("one pane's history 400 marks that pane error with its message; the page is still ready", async () => {
  const page = await mountGrid({
    answer: (m) =>
      isHistory(m) && historyOf(m)?.symbol === 'INFY'
        ? { status: 400, body: { status: 'error', message: 'Bad interval' } }
        : undefined,
  })
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  const [p0, p1] = page.info().panes
  expect(p0?.status).toBe('ready')
  // the library keeps only the status (openalgo-rest.ts:170)
  expect(p1).toMatchObject({
    id: 'p1',
    status: 'error',
    message: 'openalgo-charts: history request failed (400)',
  })
  expect(page.loadErrors()).toEqual([])
})

test('a grid that cannot be built sends error with load: true', async () => {
  grids.mockImplementation(() => {
    throw new Error('openalgo-charts grid: no room')
  })
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(() => page.loadErrors().length > 0)
  expect(page.loadErrors()).toEqual(['openalgo-charts grid: no room'])
  expect(page.ready()).toBeUndefined()
})

test('a workspace the grid refuses whole opens the fallback pane and says why', async () => {
  const init = fixtureGridInit()
  const ws = clone(init.workspace) as Obj & { layout: Obj }
  ws.layout = { ...ws.layout, columns: 9 }
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, { ...init, workspace: ws } as unknown as JSONValue)
  await waitFor(page.ready)
  expect(page.info().panes.map((p) => [p.symbol, p.exchange, p.interval])).toEqual([
    ['NIFTY', 'NSE_INDEX', '5m'],
  ])
  expect(page.errors()).toEqual([
    'The OpenAlgo web layout could not be shown: unsupported grid size',
  ])
  // nothing of a layout that is not on screen is reported as left out of it
  expect(page.info().dropped).toEqual([])
  expect(page.loadErrors()).toEqual([])
})

test('no `.oac-topbar`, `.oac-rail`, `.oac-grid__bar`, `.oac-bottombar` exists; every cell is desktop chrome', async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  // the widget keeps an empty, hidden slot for its top bar; nothing of any of them shows
  const shown = (selector: string) =>
    [...page.container.querySelectorAll(selector)].filter(
      (el) => el.closest('[hidden]') === null || el.childElementCount > 0,
    ).length
  for (const selector of [
    '.oac-topbar',
    '.oac-rail',
    '.oac-grid__bar',
    '.oac-bottombar',
    '.oac-grid__foot',
    '.oac-grid__tabs',
    '.oac-drawing-toolbar',
  ]) {
    expect([selector, shown(selector)]).toEqual([selector, 0])
  }
  const cells = page.grid().cells()
  expect(cells).toHaveLength(2)
  for (const cell of cells) expect(cell.widget.root.dataset.mobile).toBe('false')
  // the status line stays: it names each pane's instrument
  expect(page.container.querySelectorAll('.oac-statusline').length).toBe(2)
})

test('history the chart asks for goes over the bridge with the placeholder key', async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  const history = page.sent.filter(isHistory)
  expect(history.length).toBeGreaterThan(0)
  for (const m of history) {
    expect(m).toMatchObject({ method: 'POST', body: { apikey: NATIVE_KEY } })
  }
  // one emulated socket for every pane, never a network one
  const opens = page.sent.filter((m) => m.kind === 'socket' && m.op === 'open')
  expect(opens).toEqual([
    { v: 1, kind: 'socket', sid: expect.any(Number), op: 'open', url: 'wss://native.invalid/ws' },
  ])
  // nothing the page sent names a server or a key other than the placeholder
  const text = JSON.stringify(page.sent)
  expect(text).not.toMatch(/https?:\/\/(?!native\.invalid)/)
})

/**
 * The page socket's subscriptions (liveSocket.ts holds one per mode, symbol and exchange, however
 * many panes share it): by symbol, sorted.
 */
function liveSymbols(): () => string[] {
  const held = new Map<string, string>()
  const subscribe = OpenAlgoWsFeed.prototype.subscribe
  const unsubscribe = OpenAlgoWsFeed.prototype.unsubscribe
  jest.spyOn(OpenAlgoWsFeed.prototype, 'subscribe').mockImplementation(function (
    this: OpenAlgoWsFeed,
    mode,
    symbol,
    exchange,
    depth,
  ) {
    held.set(`${mode}:${symbol}:${exchange}`, symbol)
    subscribe.call(this, mode, symbol, exchange, depth)
  })
  jest.spyOn(OpenAlgoWsFeed.prototype, 'unsubscribe').mockImplementation(function (
    this: OpenAlgoWsFeed,
    mode,
    symbol,
    exchange,
  ) {
    held.delete(`${mode}:${symbol}:${exchange}`)
    unsubscribe.call(this, mode, symbol, exchange)
  })
  return () => [...held.values()].sort()
}
/** Counts the page socket's subscriptions. */
function countLive(): () => number {
  const live = liveSymbols()
  return () => live().length
}

/** The WebView's document going to the background or back, as Android pauses and resumes it. */
function setDocumentHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (hidden ? 'hidden' : 'visible'),
  })
  document.dispatchEvent(new Event('visibilitychange'))
}
afterEach(() => {
  Reflect.deleteProperty(document, 'hidden')
  Reflect.deleteProperty(document, 'visibilityState')
})

test('grid.visible false releases every live subscription and stops polls; true subscribes again and refreshes each pane once: one request per pane', async () => {
  const live = countLive()
  const visible = jest.spyOn(DataLoadingController.prototype, 'setVisible')
  const refresh = jest.spyOn(DataLoadingController.prototype, 'refresh')
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  await waitFor(() => live() === 2)
  visible.mockClear()

  page.push(GRID_TOPICS.visible, false)
  expect(live()).toBe(0)
  expect(visible.mock.calls).toEqual([[false], [false]])
  const loads = page.sent.filter(isHistory).length
  refresh.mockClear()
  visible.mockClear()

  page.push(GRID_TOPICS.visible, true)
  expect(live()).toBe(2)
  // each pane's controller ends shown, and refreshes once
  expect(visible.mock.calls.at(-1)).toEqual([true])
  expect(refresh).toHaveBeenCalledTimes(2)
  await waitFor(() => page.sent.filter(isHistory).length === loads + 2)
  // shown again while shown: nothing more
  page.push(GRID_TOPICS.visible, true)
  expect(live()).toBe(2)
  expect(refresh).toHaveBeenCalledTimes(2)
  await settle(100)
  expect(page.sent.filter(isHistory)).toHaveLength(loads + 2)
})

// Each widget follows the document's visibility on its own (openalgo-charts widget.ts: a
// visibilitychange sets its controller to !document.hidden). While native has the chart screen off
// (Settings on top), the app going to the background and back must not resume any pane.
test('with the chart screen hidden, the WebView going to the background and back resumes no pane; shown again, each pane refreshes once', async () => {
  const live = countLive()
  const visible = jest.spyOn(DataLoadingController.prototype, 'setVisible')
  const refresh = jest.spyOn(DataLoadingController.prototype, 'refresh')
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  await waitFor(() => live() === 2)
  page.push(GRID_TOPICS.visible, false)
  const loads = page.sent.filter(isHistory).length
  refresh.mockClear()
  visible.mockClear()

  setDocumentHidden(true)
  setDocumentHidden(false)
  await settle()
  expect(refresh).not.toHaveBeenCalled()
  expect(visible.mock.calls.filter(([on]) => on)).toEqual([])
  expect(live()).toBe(0)
  expect(page.sent.filter(isHistory)).toHaveLength(loads)

  page.push(GRID_TOPICS.visible, true)
  expect(live()).toBe(2)
  expect(refresh).toHaveBeenCalledTimes(2)
})

// Only the data owners wait for native (liveCandles.ts): the event itself reaches every listener,
// so each widget's saves on hiding and its bottom bar's clock still hear it while native has the
// chart screen off.
test("with the chart screen hidden, the document's visibilitychange still reaches the page's listeners", async () => {
  const live = countLive()
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  await waitFor(() => live() === 2)
  page.push(GRID_TOPICS.visible, false)
  const loads = page.sent.filter(isHistory).length
  const heard: string[] = []
  const listener = () => heard.push(document.visibilityState)
  document.addEventListener('visibilitychange', listener)
  try {
    setDocumentHidden(true)
    setDocumentHidden(false)
    await settle()
    expect(heard).toEqual(['hidden', 'visible'])
    expect(live()).toBe(0)
    expect(page.sent.filter(isHistory)).toHaveLength(loads)
  } finally {
    document.removeEventListener('visibilitychange', listener)
  }
})

test("with the chart screen showing, the WebView's own background and return refresh each pane once", async () => {
  const live = countLive()
  const refresh = jest.spyOn(DataLoadingController.prototype, 'refresh')
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  await waitFor(() => live() === 2)
  refresh.mockClear()
  setDocumentHidden(true)
  setDocumentHidden(false)
  await settle()
  expect(refresh).toHaveBeenCalledTimes(2)
  expect(live()).toBe(2)
})

// Review of 0.1.1 (nit): nothing waits in the background. While native has the chart screen off
// the page arms no look at its panes' sessions; shown again, it looks at once and arms the next.
test('grid.visible false leaves no look at the sessions armed; true looks at once and arms the next', async () => {
  const look = jest.spyOn(sessionsModule, 'nextLookMs').mockReturnValue(50)
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  // shown: the page looks every 50 ms
  const shown = look.mock.calls.length
  await settle(200)
  expect(look.mock.calls.length).toBeGreaterThan(shown)

  page.push(GRID_TOPICS.visible, false)
  const hidden = look.mock.calls.length
  await settle(200)
  expect(look.mock.calls.length).toBe(hidden)

  page.push(GRID_TOPICS.visible, true)
  expect(look.mock.calls.length).toBe(hidden + 1)
  await settle(200)
  expect(look.mock.calls.length).toBeGreaterThan(hidden + 1)
})

/**
 * A browser runs what a listener queued before the next listener runs (a microtask checkpoint
 * after each callback of a dispatch it starts); jsdom runs it after the whole dispatch. Here each
 * document listener for visibilitychange (the widgets') runs from a microtask queued when the
 * event reaches it, so anything the page queued before then runs first, as in the WebView.
 */
function browserCheckpoints() {
  const wrapped = new WeakMap<object, EventListener>()
  const add = document.addEventListener.bind(document)
  const remove = document.removeEventListener.bind(document)
  jest.spyOn(document, 'addEventListener').mockImplementation(((
    type: string,
    fn: EventListenerOrEventListenerObject,
    opts?: boolean | AddEventListenerOptions,
  ) => {
    if (type !== 'visibilitychange' || typeof fn !== 'function') return add(type, fn, opts)
    const later: EventListener = (e) => queueMicrotask(() => fn.call(document, e))
    wrapped.set(fn, later)
    return add(type, later, opts)
  }) as never)
  jest
    .spyOn(document, 'removeEventListener')
    .mockImplementation(((
      type: string,
      fn: EventListenerOrEventListenerObject,
      opts?: boolean | EventListenerOptions,
    ) => remove(type, wrapped.get(fn) ?? fn, opts)) as never)
}

test('with p1 maximized, the WebView going to the background and back leaves p0, p2 and p3 off once the widgets have shown theirs', async () => {
  browserCheckpoints()
  const live = liveSymbols()
  const visible = jest.spyOn(DataLoadingController.prototype, 'setVisible')
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fourPaneInit() as unknown as JSONValue)
  await waitFor(page.ready)
  await waitFor(() => live().length === 4)
  page.push(GRID_TOPICS.command, { op: 'maximize', pane: 'p1' })
  expect(live()).toEqual(['INFY'])
  visible.mockClear()

  setDocumentHidden(true)
  await settle()
  setDocumentHidden(false)
  await settle()
  // every widget showed its data owner again; the hidden panes' candles kept theirs off
  expect(lastVisible(page, visible)).toEqual({ p0: false, p1: true, p2: false, p3: false })
  expect(live()).toEqual(['INFY'])
})

test('a calendars push reaches every cell; redraw reloads a cell in error', async () => {
  const applied = jest.spyOn(Chart.prototype, 'setSessionCalendar')
  let fail = true
  const page = await mountGrid({
    answer: (m) =>
      isHistory(m) && fail && historyOf(m)?.symbol === 'INFY'
        ? { status: 504, body: { status: 'error' } }
        : undefined,
  })
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  expect(page.info().panes.map((p) => p.status)).toEqual(['ready', 'error'])

  // a holiday that Friday: both NSE panes take it on their own charts
  applied.mockClear()
  page.push(GRID_TOPICS.calendars, { NSE: { ...NSE, exceptions: { '2026-11-27': [] } } })
  const charts = new Set(applied.mock.contexts)
  expect(charts).toEqual(
    new Set(
      page
        .grid()
        .cells()
        .map((c) => c.widget.chart),
    ),
  )
  for (const call of applied.mock.calls) {
    expect(call[0]?.sessionFrom(FRIDAY_1030)?.date).toBe('2026-11-30')
  }

  const loads = () =>
    page.sent.filter((m) => isHistory(m) && historyOf(m)?.symbol === 'INFY').length
  const before = loads()
  const nifty = page.sent.filter((m) => isHistory(m) && historyOf(m)?.symbol === 'NIFTY').length
  fail = false
  page.push(GRID_TOPICS.redraw, null)
  await waitFor(() => loads() > before)
  // the pane that recovered says so
  await waitFor(() => page.paneEvents().some((p) => p.id === 'p1' && p.status === 'ready'))
  // the pane that was not in error was left alone
  await settle()
  expect(page.sent.filter((m) => isHistory(m) && historyOf(m)?.symbol === 'NIFTY')).toHaveLength(
    nifty,
  )
})

test('a calendars push that comes while the grid is being built is the one it opens with', async () => {
  const applied = jest.spyOn(Chart.prototype, 'setSessionCalendar')
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  // the page is still registering the trader's OpenScript study: there is no grid yet
  page.push(GRID_TOPICS.calendars, { NSE: { ...NSE, exceptions: { '2026-11-27': [] } } })
  await waitFor(page.ready)
  expect(applied.mock.calls.at(-1)?.[0]?.sessionFrom(FRIDAY_1030)?.date).toBe('2026-11-30')
})

// ── the grid of four (task 7): focus, maximize, the layout native's overlays follow ─────────

/** The shared example on a 2x2 grid: its p0 and p1, then p2 BANKNIFTY and p3 RELIANCE at 5m. */
function fourPaneInit(): GridInit {
  const init = fixtureGridInit()
  const ws = clone(init.workspace) as Obj & { panes: Array<Obj & { chart: Obj }> }
  const [p0, p1] = ws.panes as [Obj & { chart: Obj }, Obj & { chart: Obj }]
  const plain = (id: string, symbol: string, exchange: string) => ({
    ...clone(p1),
    id,
    symbol,
    exchange,
    interval: '5m',
    chartType: 'candlestick',
    chart: { version: p1.chart.version, indicators: [] },
  })
  ws.panes = [p0, p1, plain('p2', 'BANKNIFTY', 'NSE_INDEX'), plain('p3', 'RELIANCE', 'NSE')]
  ws.layout = {
    rows: 2,
    columns: 2,
    slots: ['p0', 'p1', 'p2', 'p3'].map((paneId, i) => ({
      paneId,
      row: Math.floor(i / 2),
      column: i % 2,
      rowSpan: 1,
      columnSpan: 1,
    })),
    preset: '2x2',
    rowWeights: [1, 1],
    columnWeights: [1, 1],
  }
  return { ...init, workspace: ws as unknown as GridInit['workspace'] }
}

/** The page's `layout` events, in order. */
const layouts = (page: Awaited<ReturnType<typeof mountGrid>>) =>
  page
    .events()
    .flatMap((e) =>
      e.name === 'layout' ? [{ cells: e.cells, maximized: e.maximized, viewport: e.viewport }] : [],
    )

/** Each pane's controller, by pane id, as the grid built it. */
const controllers = (page: Awaited<ReturnType<typeof mountGrid>>) =>
  new Map(
    page
      .grid()
      .cells()
      .map((c) => [c.widget.dataController, c.id] as const),
  )

/** The last setVisible each pane's controller was given since the spy was cleared. */
function lastVisible(page: Awaited<ReturnType<typeof mountGrid>>, spy: jest.SpyInstance) {
  const ids = controllers(page)
  const last: Record<string, boolean> = {}
  spy.mock.calls.forEach(([on], i) => {
    const id = ids.get(spy.mock.contexts[i] as DataLoadingController)
    if (id !== undefined) last[id] = on as boolean
  })
  return last
}

test('focus p2 sends active p2', async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fourPaneInit() as unknown as JSONValue)
  await waitFor(page.ready)
  expect(page.grid().active().id).toBe('p1')
  const before = page.events().length
  page.push(GRID_TOPICS.command, { op: 'focus', pane: 'p2' })
  expect(page.grid().active().id).toBe('p2')
  expect(page.events().slice(before)).toEqual([{ v: 1, kind: 'event', name: 'active', id: 'p2' }])
  // the pane already active: said again, nothing else
  page.push(GRID_TOPICS.command, { op: 'focus', pane: 'p2' })
  expect(page.events().slice(before)).toEqual([
    { v: 1, kind: 'event', name: 'active', id: 'p2' },
    { v: 1, kind: 'event', name: 'active', id: 'p2' },
  ])
  expect(page.errors()).toEqual([])
})

test("maximize p1 releases p0, p2, p3's live subscriptions and stops their polls; restore brings each back with one refresh", async () => {
  const live = liveSymbols()
  const visible = jest.spyOn(DataLoadingController.prototype, 'setVisible')
  const refresh = jest.spyOn(DataLoadingController.prototype, 'refresh')
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fourPaneInit() as unknown as JSONValue)
  await waitFor(page.ready)
  await waitFor(() => live().length === 4)
  visible.mockClear()
  refresh.mockClear()

  page.push(GRID_TOPICS.command, { op: 'maximize', pane: 'p1' })
  expect(page.grid().maximized()).toBe('p1')
  expect(page.grid().active().id).toBe('p1')
  expect(live()).toEqual(['INFY'])
  // the pane on screen stays shown: its controller is told so, and as it already is, it does not
  // refresh (data-controller.ts:586-591)
  expect(lastVisible(page, visible)).toEqual({ p0: false, p1: true, p2: false, p3: false })
  expect(refresh).not.toHaveBeenCalled()
  visible.mockClear()

  // another pane maximized in its place: the grid says only that the active pane changed
  page.push(GRID_TOPICS.command, { op: 'maximize', pane: 'p2' })
  expect(page.grid().maximized()).toBe('p2')
  expect(live()).toEqual(['BANKNIFTY'])
  expect(lastVisible(page, visible)).toEqual({ p0: false, p1: false, p2: true, p3: false })
  expect(layouts(page).at(-1)).toMatchObject({ cells: [{ id: 'p2' }], maximized: 'p2' })
  page.push(GRID_TOPICS.command, { op: 'maximize', pane: 'p1' })
  expect(live()).toEqual(['INFY'])
  // each pane shown again refreshed once: p2, then p1
  await settle()
  const loads = page.sent.filter(isHistory).length
  refresh.mockClear()
  visible.mockClear()

  page.push(GRID_TOPICS.command, { op: 'maximize', pane: null })
  expect(page.grid().maximized()).toBeNull()
  expect(live()).toEqual(['BANKNIFTY', 'INFY', 'NIFTY', 'RELIANCE'])
  // each pane that was off ends shown, and refreshes once; the one on screen throughout does not
  expect(lastVisible(page, visible)).toEqual({ p0: true, p1: true, p2: true, p3: true })
  const refreshed = refresh.mock.contexts.map((c) =>
    controllers(page).get(c as DataLoadingController),
  )
  expect(refreshed.sort()).toEqual(['p0', 'p2', 'p3'])
  await waitFor(() => page.sent.filter(isHistory).length === loads + 3)
  expect(page.errors()).toEqual([])
})

test('layout lists one rect while maximized and four otherwise', async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fourPaneInit() as unknown as JSONValue)
  await waitFor(page.ready)
  // sent at ready: every cell, in reading order, and the page's size
  const atReady = layouts(page).at(-1)
  expect(atReady?.cells.map((c) => c.id)).toEqual(['p0', 'p1', 'p2', 'p3'])
  expect(atReady?.maximized).toBeNull()
  expect(atReady?.viewport).toEqual({ w: window.innerWidth, h: window.innerHeight })
  for (const c of atReady?.cells ?? []) {
    expect(c).toEqual({
      id: c.id,
      x: expect.any(Number),
      y: expect.any(Number),
      w: expect.any(Number),
      h: expect.any(Number),
    })
  }

  page.push(GRID_TOPICS.command, { op: 'maximize', pane: 'p2' })
  expect(layouts(page).at(-1)).toMatchObject({ cells: [{ id: 'p2' }], maximized: 'p2' })
  page.push(GRID_TOPICS.command, { op: 'maximize', pane: null })
  expect(
    layouts(page)
      .at(-1)
      ?.cells.map((c) => c.id),
  ).toEqual(['p0', 'p1', 'p2', 'p3'])
  expect(layouts(page).at(-1)?.maximized).toBeNull()

  // a resize of the WebView: the cells again, at their new places
  const count = layouts(page).length
  const p3 = page.cell('p3').element
  jest
    .spyOn(p3, 'getBoundingClientRect')
    .mockReturnValue({ left: 480.4, top: 240.6, width: 479.5, height: 239, x: 0, y: 0 } as DOMRect)
  window.dispatchEvent(new Event('resize'))
  expect(layouts(page)).toHaveLength(count + 1)
  expect(layouts(page).at(-1)?.cells.at(-1)).toEqual({ id: 'p3', x: 480, y: 241, w: 480, h: 239 })
})

test('a command for p9 changes nothing and reports once', async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fourPaneInit() as unknown as JSONValue)
  await waitFor(page.ready)
  const before = page.events().length
  const error = { v: 1, kind: 'event', name: 'error', message: 'There is no chart p9.', pane: 'p9' }
  for (const command of [
    { op: 'focus', pane: 'p9' },
    { op: 'maximize', pane: 'p9' },
    { op: 'zoom', pane: 'p9', dir: 1 },
    // one fill naming p9 changes none of its cells, p1 included
    {
      op: 'fill',
      cells: [
        { pane: 'p1', inst: { exchange: 'NSE_INDEX', symbol: 'BANKNIFTY' }, interval: '5m' },
        { pane: 'p9', inst: { exchange: 'NSE', symbol: 'TCS' }, interval: '5m' },
      ],
    },
  ] as JSONValue[]) {
    const n = page.events().length
    page.push(GRID_TOPICS.command, command)
    expect(page.events().slice(n)).toEqual([error])
  }
  expect(page.events()).toHaveLength(before + 4)
  expect(page.grid().active().id).toBe('p1')
  expect(page.grid().maximized()).toBeNull()
  expect(page.cell('p1').widget.symbol()).toBe('INFY')
  // the pane menu's commands (task 9a) for p9: the same, and nothing changes
  for (const command of [
    { op: 'symbol', pane: 'p9', inst: { exchange: 'NSE', symbol: 'TCS' } },
    { op: 'interval', pane: 'p9', interval: '15m' },
    { op: 'chartType', pane: 'p9', chartType: 'line' },
    { op: 'addStudy', pane: 'p9', indicatorId: 'rsi' },
    { op: 'removeStudy', pane: 'p9', instanceId: 'i2' },
    { op: 'studySettings', pane: 'p9', instanceId: 'i2', settings: { length: 3 } },
  ] as JSONValue[]) {
    const n = page.events().length
    page.push(GRID_TOPICS.command, command)
    expect(page.events().slice(n)).toEqual([error])
  }
})

// ── the TV's own layouts (owner, 2026-11-30) ─────────────────────────────────────────────────

test('setLayout 2h shows two cells and sends layout with two rects', async () => {
  const page = await mountGrid()
  page.push(
    GRID_TOPICS.init,
    fixtureGridInit({
      source: 'none',
      workspace: null,
      settings: {},
      drawings: {},
      setup: null,
    }) as unknown as JSONValue,
  )
  await waitFor(page.ready)
  expect(
    page
      .grid()
      .cells()
      .map((c) => c.id),
  ).toEqual(['p0'])
  const before = page.events().length
  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '1x2' })
  const grid = page.grid()
  expect(grid.cells().map((c) => [c.id, c.row, c.column])).toEqual([
    ['p0', 0, 0],
    ['p1', 0, 1],
  ])
  expect(grid.layout()).toMatchObject({ rows: 1, columns: 2, preset: '1x2' })
  const after = page.events().slice(before)
  // the pane it made first, loading the instrument it copied, then the layout, which names it for
  // native to fill (task 11b: nothing was kept off screen to bring back)
  expect(after.map((e) => e.name)).toEqual(['pane', 'layout'])
  expect(after.at(-1)).toMatchObject({ name: 'layout', fill: ['p1'] })
  expect(
    layouts(page)
      .at(-1)
      ?.cells.map((c) => c.id),
  ).toEqual(['p0', 'p1'])
  expect(page.paneEvents().at(-1)).toMatchObject({ id: 'p1', symbol: 'NIFTY', status: 'loading' })
  // once loaded it says so
  await waitFor(() => page.paneEvents().some((p) => p.id === 'p1' && p.status === 'ready'))
  // back to one: the made pane goes, and its live subscription with it
  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '1x1' })
  expect(
    page
      .grid()
      .cells()
      .map((c) => c.id),
  ).toEqual(['p0'])
  expect(
    layouts(page)
      .at(-1)
      ?.cells.map((c) => c.id),
  ).toEqual(['p0'])
  // a layout the TV does not offer is refused, and nothing changes (jsdom would print the
  // uncaught error; the page's own listener runs first)
  const quiet = (e: Event) => e.preventDefault()
  window.addEventListener('error', quiet)
  try {
    page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '4x4' } as JSONValue)
  } finally {
    window.removeEventListener('error', quiet)
  }
  expect(page.errors().at(-1)).toBe('openalgo-tv: grid.command is not a GridCommand')
  expect(page.grid().cells()).toHaveLength(1)
})

test("setLayout 1x1 sent before three panes' first data still ends in ready, on the active pane", async () => {
  // p0, p2 and p3's history never answers: their first loads have not settled when they go
  const held = new Set(['NIFTY', 'BANKNIFTY', 'RELIANCE'])
  const page = await mountGrid({
    answer: (m) =>
      isHistory(m) && held.has(String(historyOf(m)?.symbol))
        ? new Promise<DomReply>(() => {})
        : undefined,
  })
  page.push(GRID_TOPICS.init, fourPaneInit() as unknown as JSONValue)
  await waitFor(() => grids.mock.results.length > 0 && page.sent.filter(isHistory).length >= 4)
  expect(page.ready()).toBeUndefined()
  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '1x1' })
  await waitFor(page.ready)
  expect(page.info().panes.map((p) => [p.id, p.symbol, p.status])).toEqual([
    ['p1', 'INFY', 'ready'],
  ])
  expect(page.info().active).toBe('p1')
  expect(page.loadErrors()).toEqual([])
})

test('a layout with fewer cells keeps the active pane: 1 x 1 with p3 active keeps p3; 2 side by side keeps p0 and p3', async () => {
  const live = liveSymbols()
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fourPaneInit() as unknown as JSONValue)
  await waitFor(page.ready)
  await waitFor(() => live().length === 4)
  page.push(GRID_TOPICS.command, { op: 'focus', pane: 'p3' })
  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '1x1' })
  expect(
    page
      .grid()
      .cells()
      .map((c) => [c.id, c.widget.symbol()]),
  ).toEqual([['p3', 'RELIANCE']])
  expect(page.grid().active().id).toBe('p3')
  expect(
    layouts(page)
      .at(-1)
      ?.cells.map((c) => c.id),
  ).toEqual(['p3'])
  // the panes that went gave up their live subscriptions
  expect(live()).toEqual(['RELIANCE'])

  await page.unmount()
  const again = await mountGrid()
  again.push(GRID_TOPICS.init, fourPaneInit() as unknown as JSONValue)
  await waitFor(again.ready)
  again.push(GRID_TOPICS.command, { op: 'focus', pane: 'p3' })
  again.push(GRID_TOPICS.command, { op: 'setLayout', preset: '1x2' })
  expect(
    again
      .grid()
      .cells()
      .map((c) => c.id),
  ).toEqual(['p0', 'p3'])
  expect(again.grid().active().id).toBe('p3')
  expect(again.errors()).toEqual([])
})

test("fill sets p1 to BANKNIFTY at the first pane's interval", async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  // p0 NIFTY at 5m, p1 INFY at 15m, linked with p0 as the web links them
  expect(page.cell('p1').linkGroup).not.toBeNull()
  const before = page.events().length
  page.push(GRID_TOPICS.command, {
    op: 'fill',
    cells: [{ pane: 'p1', inst: { exchange: 'NSE_INDEX', symbol: 'BANKNIFTY' }, interval: '5m' }],
  })
  const p1 = page.cell('p1')
  expect([p1.widget.symbol(), p1.widget.exchange(), p1.widget.interval()]).toEqual([
    'BANKNIFTY',
    'NSE_INDEX',
    '5m',
  ])
  // a pane the TV filled links with no other, so what it shows never moves another pane
  expect(p1.linkGroup).toBeNull()
  // p0 is as it was
  const p0 = page.cell('p0').widget
  expect([p0.symbol(), p0.interval()]).toEqual(['NIFTY', '5m'])
  expect(page.events().slice(before)).toEqual([
    {
      v: 1,
      kind: 'event',
      name: 'pane',
      pane: expect.objectContaining({
        id: 'p1',
        symbol: 'BANKNIFTY',
        interval: '5m',
        status: 'loading',
      }),
    },
  ])
  await waitFor(() =>
    page.sent.some(
      (m) =>
        isHistory(m) && historyOf(m)?.symbol === 'BANKNIFTY' && historyOf(m)?.interval === '5m',
    ),
  )
  await waitFor(() =>
    page
      .paneEvents()
      .some((p) => p.id === 'p1' && p.symbol === 'BANKNIFTY' && p.status === 'ready'),
  )
  expect(page.errors()).toEqual([])
})

test('links go to native; errors and rejections in the page are reported', async () => {
  const page = await mountGrid()
  const a = document.createElement('a')
  a.href = 'https://openalgo.in/discord'
  document.body.append(a)
  a.click()
  a.remove()
  expect(page.events().find((e) => e.name === 'link')).toMatchObject({
    url: 'https://openalgo.in/discord',
  })

  const rejection = Object.assign(new Event('unhandledrejection'), { reason: new Error('lost') })
  window.dispatchEvent(rejection)
  expect(page.errors()).toEqual(['lost'])
  // a page's own error is not a failed load
  expect(page.loadErrors()).toEqual([])
})

test("Chromium's ResizeObserver warning is dropped, and at most one page error a second goes", async () => {
  let now = 1_000_000
  jest.spyOn(Date, 'now').mockImplementation(() => now)
  const page = await mountGrid()
  const raise = (message: string, error: unknown = null) =>
    window.dispatchEvent(new ErrorEvent('error', { message, error }))
  raise('ResizeObserver loop completed with undelivered notifications.')
  raise('ResizeObserver loop limit exceeded')
  expect(page.errors()).toEqual([])

  // a throw on every frame: one report a second
  for (let i = 0; i < 60; i++) {
    raise('Script error.', new Error(`frame ${i}`))
    now += 16
  }
  expect(page.errors()).toEqual(['frame 0'])
  now += 1_000
  raise('Script error.', new Error('later'))
  expect(page.errors()).toEqual(['frame 0', 'later'])
  expect(page.loadErrors()).toEqual([])
})

test("a push that throws out of deliver, inside expo's injected script, is reported", async () => {
  const page = await mountGrid()
  // jsdom would print the uncaught error; the page's own listener runs first.
  const quiet = (e: Event) => e.preventDefault()
  window.addEventListener('error', quiet)
  try {
    page.push(GRID_TOPICS.init, { fallback: null })
  } finally {
    window.removeEventListener('error', quiet)
  }
  expect(page.errors()).toEqual(['openalgo-tv: grid.init is not a GridInit'])
})

test('the fixture is the one the page is told about', () => {
  // the shared example's grid: p0 NIFTY with five studies, p1 INFY, the web's active p1
  expect(SYNC.workspace.panes.map((p) => p.id)).toEqual(['p0', 'p1'])
  expect(fixtureGridInit().workspace?.activePaneId).toBe('p1')
})

test('the page saves nothing: no storage or intent message, and no persist', async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  await settle(100)
  const kinds = new Set(page.sent.map((m) => m.kind as string))
  expect([...kinds].sort()).toEqual(['event', 'request', 'socket'])
  const options = grids.mock.calls[0]?.[1] as Obj
  expect(options.persist).toBeUndefined()
  expect(options.storage).toBeUndefined()
})

// ── a quiet chart (task 7b, rulings M2-R8 and M2-R11) ──────────────────────────────────────────
// On the owner's TV before the 09:15 open, a pre-open tick made a candle at 08:25 IST, every 30 s
// tail poll then asked history for a day with no candles yet, and the widget stacked a toast per
// poll with a Retry the remote cannot reach. The live builder now has no bucket for a tick outside
// the session (OpenAlgo web's /trading, liveCandles.ts), so no such candle forms, every tail read
// reaches the last session, and a pane polls as the web does, in session or not. A real failure
// reaches native once per pane, and the widget's own toasts and rows are never shown.

/** NIFTY's 5-minute candles on Monday 30 November 2026, 09:15 to 15:25 IST. */
const NOV30 = Array.from({ length: 75 }, (_, i) => ({
  timestamp: utc('2026-11-30T03:45:00Z') + 300 * i,
  open: 25960,
  high: 25970,
  low: 25950,
  close: 25965,
  volume: 0,
}))
const NOV30_1525 = utc('2026-11-30T09:55:00Z')
const istDate = (t: number) => new Date((t + 19_800) * 1000).toISOString().slice(0, 10)
const bodyOf = (m: DomToNative) =>
  (m.kind === 'request' ? m.body : {}) as { start_date: string; end_date: string }
/** OpenAlgo's history by IST dates: 30 November's candles, and none on 1 December before the open. */
function sessionHistory(m: DomToNative): DomReply | undefined {
  if (!isHistory(m)) return undefined
  const { start_date, end_date } = bodyOf(m)
  return ok(
    NOV30.filter((r) => istDate(r.timestamp) >= start_date && istDate(r.timestamp) <= end_date),
  )
}
const BAD_GATEWAY: DomReply = { status: 502, body: { status: 'error', message: 'Bad gateway' } }
const FAILED_502 = 'openalgo-charts: history request failed (502)'

/** The test's pace: a tail poll every 100 ms, and the page looks at its sessions every 50 ms. */
function fastPolls() {
  const real = gridOptionsModule.gridOptions
  jest.spyOn(gridOptionsModule, 'gridOptions').mockImplementation((init, o) => {
    const options = real(init, o)
    return { ...options, loading: { ...options.loading, pollIntervalMs: 100 } }
  })
  jest.spyOn(sessionsModule, 'nextLookMs').mockReturnValue(50)
}

/** No web setup: one NSE_INDEX:NIFTY pane at 5m. */
const NIFTY_ONLY = fixtureGridInit({
  source: 'none',
  workspace: null,
  settings: {},
  drawings: {},
  setup: null,
}) as unknown as JSONValue

type Page = Awaited<ReturnType<typeof mountGrid>>
const sends = (page: Page) =>
  page.sent.flatMap((m) => (m.kind === 'socket' && m.op === 'send' ? [m.data] : []))
/** The page's one socket, opened and authenticated as native's emulation answers it. */
async function openSocket(page: Page): Promise<number> {
  await waitFor(() => page.sent.some((m) => m.kind === 'socket' && m.op === 'open'))
  const opened = page.sent.find((m) => m.kind === 'socket' && m.op === 'open')
  const sid = opened?.kind === 'socket' ? opened.sid : -1
  page.socket(sid, { event: 'open' })
  await waitFor(() => sends(page).some((d) => d.includes('authenticate')))
  page.socket(sid, { type: 'auth', status: 'success' })
  await waitFor(() => sends(page).some((d) => d.includes('"action":"subscribe"')))
  return sid
}
/** NIFTY's last price with no trade time: the broker's snapshot the TV's page got before the open. */
const tick = (ltp: number) => ({
  type: 'market_data',
  symbol: 'NIFTY',
  exchange: 'NSE_INDEX',
  mode: 1,
  data: { ltp },
})
const histories = (page: Page) => page.sent.filter(isHistory)

test('before the open a pre-open tick on NSE_INDEX 5m makes no candle and nothing is wrong; the pane polls all the same, as the web does, each tail read reaching the last session; a tick in the session is a candle', async () => {
  setClock(PRE_OPEN)
  fastPolls()
  const page = await mountGrid({ answer: sessionHistory })
  page.push(GRID_TOPICS.init, NIFTY_ONLY)
  await waitFor(page.ready)
  expect(page.info().panes[0]?.status).toBe('ready')
  const controller = page.grid().cells()[0]?.widget.dataController
  const last = () => controller?.bars().at(-1)?.time
  expect(last()).toBe(NOV30_1525)
  const sid = await openSocket(page)

  // 08:25 IST: the broker's snapshot of the last price, with no trade time
  page.socket(sid, tick(26150.55))
  const asked = histories(page).length
  await settle(500)
  expect(last()).toBe(NOV30_1525)
  expect(controller?.bars().at(-1)?.close).toBe(25965)
  // polled before the open (every 100 ms here, 30 s on the TV), each read reaching 30 November
  expect(histories(page).length).toBeGreaterThan(asked + 2)
  for (const m of histories(page).slice(asked)) {
    expect(bodyOf(m)).toMatchObject({ start_date: '2026-11-30', end_date: '2026-12-01' })
  }
  expect(page.paneEvents()).toEqual([])
  expect(page.errors()).toEqual([])

  // 09:15:01 IST: a tick in the session is a candle
  setClock('2026-12-01T03:45:01Z')
  page.socket(sid, tick(26160))
  await waitFor(() => last() === utc('2026-12-01T03:45:00Z'))
  expect(page.paneEvents()).toEqual([])
  expect(page.errors()).toEqual([])
})

test('an empty refresh before the open is not a problem: native hears nothing', async () => {
  setClock(PRE_OPEN)
  let empty = false
  const page = await mountGrid({
    answer: (m) => (isHistory(m) && empty ? ok([]) : sessionHistory(m)),
  })
  page.push(GRID_TOPICS.init, NIFTY_ONLY)
  await waitFor(page.ready)
  const controller = page.grid().cells()[0]?.widget.dataController as DataLoadingController
  empty = true
  const asked = histories(page).length
  await act(() => controller.refresh())
  expect(histories(page)).toHaveLength(asked + 1)
  // the library calls it stale (data-controller.ts:317); with the market closed it is nothing new
  expect(controller.getState().status).toBe('stale')
  await settle()
  expect(page.paneEvents()).toEqual([])
  expect(page.errors()).toEqual([])
})

test('in the session, history failing is one stale event for the pane with its reason, not one per poll; recovering is one ready', async () => {
  fastPolls()
  let down = false
  const page = await mountGrid({
    answer: (m) => (isHistory(m) && down ? BAD_GATEWAY : undefined),
  })
  page.push(GRID_TOPICS.init, NIFTY_ONLY)
  await waitFor(page.ready)
  const id = page.info().panes[0]?.id
  down = true
  const asked = histories(page).length
  await waitFor(() => histories(page).length >= asked + 4)
  expect(page.paneEvents().map((p) => [p.id, p.status, p.message])).toEqual([
    [id, 'stale', FAILED_502],
  ])
  down = false
  await waitFor(() => page.paneEvents().length === 2)
  expect(page.paneEvents()[1]).toMatchObject({ id, status: 'ready' })
  expect(page.paneEvents()[1]).not.toHaveProperty('message')
  await settle(300)
  expect(page.paneEvents()).toHaveLength(2)
  expect(page.errors()).toEqual([])
})

// Review of the backfill (finding 3): a pane polls outside the session now, as the web's tab does,
// so history can fail at 03:00 IST, when the owner's server ends its broker session. Once a refresh
// after the close has brought the session's last candles, that is nothing for the trader to act
// on: the pane polls on and repairs itself when history answers. Before such an answer the
// session's last candles may be missing, and the pane says so.
test('after the close, history failing is nothing new once a refresh after the close answered: native hears nothing, and the pane polls on', async () => {
  // 16:00 IST: the TV turned on after the 15:30 close
  setClock('2026-12-01T10:30:00Z')
  fastPolls()
  let down = false
  const page = await mountGrid({
    answer: (m) => (isHistory(m) && down ? BAD_GATEWAY : dayHistory(m)),
  })
  page.push(GRID_TOPICS.init, NIFTY_ONLY)
  await waitFor(page.ready)
  const controller = page.grid().cells()[0]?.widget.dataController
  expect(controller?.bars().at(-1)?.time).toBe(utc('2026-12-01T09:55:00Z'))
  // 03:00 IST: the server's broker session ends
  setClock('2026-12-01T21:30:00Z')
  down = true
  const asked = histories(page).length
  await waitFor(() => histories(page).length >= asked + 4)
  expect(controller?.getState().status).toBe('stale')
  expect(page.paneEvents()).toEqual([])
  expect(page.errors()).toEqual([])
  // its candles are kept
  expect(controller?.bars().at(-1)?.time).toBe(utc('2026-12-01T09:55:00Z'))
})

test("after the close, history failing before any answer since the session is stale: the session's last candles may be missing", async () => {
  fastPolls()
  let down = false
  const page = await mountGrid({
    answer: (m) => (isHistory(m) && down ? BAD_GATEWAY : dayHistory(m)),
  })
  page.push(GRID_TOPICS.init, NIFTY_ONLY)
  await waitFor(page.ready)
  const id = page.info().panes[0]?.id
  // 10:30 IST answered; 16:00 IST, after the close, history fails from its first poll on
  setClock('2026-12-01T10:30:00Z')
  down = true
  const asked = histories(page).length
  await waitFor(() => histories(page).length >= asked + 3)
  expect(page.paneEvents().map((p) => [p.id, p.status, p.message])).toEqual([
    [id, 'stale', FAILED_502],
  ])
  // history back: the pane is ready, and from then on a failure tonight is nothing new
  down = false
  await waitFor(() => page.paneEvents().length === 2)
  expect(page.paneEvents()[1]).toMatchObject({ id, status: 'ready' })
  setClock('2026-12-01T21:30:00Z')
  down = true
  const again = histories(page).length
  await waitFor(() => histories(page).length >= again + 3)
  expect(page.paneEvents()).toHaveLength(2)
  expect(page.errors()).toEqual([])
})

test("a 502 on a pane's first load is that pane's error at ready and is not repeated; a redraw for one pane loads that pane alone again", async () => {
  fastPolls()
  let down = true
  const page = await mountGrid({ answer: (m) => (isHistory(m) && down ? BAD_GATEWAY : undefined) })
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  expect(page.info().panes.map((p) => [p.id, p.status, p.message])).toEqual([
    ['p0', 'error', FAILED_502],
    ['p1', 'error', FAILED_502],
  ])
  const p0 = jest.spyOn(page.cell('p0').widget, 'reload')
  const p1 = jest.spyOn(page.cell('p1').widget, 'reload')
  await settle(400)
  expect(page.paneEvents()).toEqual([])

  // still down: p1 alone loads again, and its error is not said twice
  page.push(GRID_TOPICS.redraw, { pane: 'p1' })
  expect(p1).toHaveBeenCalledTimes(1)
  expect(p0).not.toHaveBeenCalled()
  await settle(200)
  expect(page.paneEvents()).toEqual([])

  down = false
  page.push(GRID_TOPICS.redraw, { pane: 'p1' })
  await waitFor(() => page.paneEvents().length > 0)
  await settle(200)
  expect(page.paneEvents().map((p) => [p.id, p.status])).toEqual([['p1', 'ready']])
  expect(p0).not.toHaveBeenCalled()
  // a redraw for every pane (the screen back in front) loads the one still in error
  page.push(GRID_TOPICS.redraw, null)
  expect(p0).toHaveBeenCalledTimes(1)
  expect(p1).toHaveBeenCalledTimes(2)
})

test("the widget's own toasts and status rows are never shown: their buttons are out of the remote's reach", async () => {
  let down = false
  const page = await mountGrid({
    answer: (m) => (isHistory(m) && down ? BAD_GATEWAY : undefined),
  })
  page.push(GRID_TOPICS.init, NIFTY_ONLY)
  await waitFor(page.ready)
  const widget = page.grid().cells()[0]?.widget
  down = true
  await act(async () => {
    await widget?.dataController?.refresh()
  })
  await waitFor(() => page.paneEvents().some((p) => p.status === 'stale'))
  // openalgo-charts 2.7.5 has no option or state for them (toast.ts, data-status.ts): the page
  // hides the widget's toast stack and its status row, and they are there to hide
  const root = widget?.root as HTMLElement
  const toasts = [...root.querySelectorAll('.oac-toast')]
  const rows = [...root.querySelectorAll('.oac-data-status')]
  expect(toasts.length).toBeGreaterThan(0)
  expect(rows.length).toBeGreaterThan(0)
  for (const el of [...toasts, ...rows]) {
    const hidden = (e: Element | null): boolean =>
      e !== null && (getComputedStyle(e).display === 'none' || hidden(e.parentElement))
    expect([el.className, hidden(el)]).toEqual([el.className, true])
  }
})

// ── fix round 1 (task 7b review) ───────────────────────────────────────────────────────────────

/** 1 December's 5-minute candles, 09:15 to 15:25 IST. */
const DEC1 = NOV30.map((r) => ({ ...r, timestamp: r.timestamp + 86_400 }))
/** History as a broker keeps it: 30 November and 1 December by IST dates, closed candles only. */
function dayHistory(m: DomToNative): DomReply | undefined {
  if (!isHistory(m)) return undefined
  const { start_date, end_date } = bodyOf(m)
  const now = Date.now() / 1000
  return ok(
    [...NOV30, ...DEC1].filter(
      (r) =>
        istDate(r.timestamp) >= start_date &&
        istDate(r.timestamp) <= end_date &&
        r.timestamp + 300 <= now,
    ),
  )
}

test('a pane hidden in the session and shown again after the close refreshes once: its tail is filled', async () => {
  const page = await mountGrid({ answer: dayHistory })
  page.push(GRID_TOPICS.init, NIFTY_ONLY)
  await waitFor(page.ready)
  const controller = page.grid().cells()[0]?.widget.dataController
  const last = () => controller?.bars().at(-1)?.time
  // 10:30 IST: the last closed candle is 10:25
  expect(last()).toBe(utc('2026-12-01T04:55:00Z'))
  // Settings over the chart in the session; back at 16:00 IST, after the close
  page.push(GRID_TOPICS.visible, false)
  setClock('2026-12-01T10:30:00Z')
  const asked = histories(page).length
  page.push(GRID_TOPICS.visible, true)
  await waitFor(() => last() === utc('2026-12-01T09:55:00Z'), 3000)
  expect(histories(page)).toHaveLength(asked + 1)
  // that one refresh at once; its next poll is 30 s away
  await settle(300)
  expect(histories(page)).toHaveLength(asked + 1)
  expect(page.paneEvents()).toEqual([])
})

test("the session's first tick opens its 09:15 candle, and the gap repair reaches back to the last session at once (refreshOnGap); no candle for today in history yet is no problem", async () => {
  setClock(PRE_OPEN)
  // history has 30 November, and nothing for today while its first candle forms
  const page = await mountGrid({ answer: sessionHistory })
  page.push(GRID_TOPICS.init, NIFTY_ONLY)
  await waitFor(page.ready)
  const controller = page.grid().cells()[0]?.widget.dataController
  const last = () => controller?.bars().at(-1)?.time
  expect(last()).toBe(NOV30_1525)
  const sid = await openSocket(page)
  // the socket's open refreshed the pane once
  await waitFor(() => controller?.getState().status === 'ready')
  await settle(100)

  // 09:15:00.2 IST: the session's first tick
  setClock('2026-12-01T03:45:00.200Z')
  const asked = histories(page).length
  page.socket(sid, tick(26160))
  await waitFor(() => last() === utc('2026-12-01T03:45:00Z'), 3000)
  await waitFor(() => histories(page).length > asked, 3000)
  expect(bodyOf(histories(page)[asked] as DomToNative)).toMatchObject({
    start_date: '2026-11-30',
    end_date: '2026-12-01',
  })
  await settle(300)
  // today's empty answers before its first candle closes are not a problem
  expect(page.paneEvents()).toEqual([])
  expect(page.errors()).toEqual([])
  expect(last()).toBe(utc('2026-12-01T03:45:00Z'))
})

// ── live candles and their repair, as OpenAlgo web's /trading (liveCandles.ts) ─────────────────

/** The page's 5-minute bucket now (UTC s). */
const bucketNow = () => Math.floor(Date.now() / 300_000) * 300
/** An index tick on the page's socket with its own time (UTC s). */
const tickAt = (ltp: number, time: number, symbol = 'NIFTY', exchange = 'NSE_INDEX') => ({
  type: 'market_data',
  symbol,
  exchange,
  mode: 1,
  data: { ltp, timestamp: time },
})
/** The page socket's frames that name a symbol: each one's action. */
const actionsFor = (page: Page, symbol: string) =>
  sends(page)
    .filter((d) => d.includes(`"symbol":"${symbol}"`))
    .map((d) => (JSON.parse(d) as { action: string }).action)

test("FEED_OPEN (the app's feed live again) refreshes each shown pane once, at once; a pane behind a maximized one is not shown and waits", async () => {
  const refresh = jest.spyOn(DataLoadingController.prototype, 'refresh')
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fourPaneInit() as unknown as JSONValue)
  await waitFor(page.ready)
  const sid = await openSocket(page)
  await settle(100)
  const panesRefreshed = () =>
    refresh.mock.contexts.map((c) => controllers(page).get(c as DataLoadingController)).sort()
  refresh.mockClear()
  const loads = page.sent.filter(isHistory).length
  page.socket(sid, FEED_OPEN)
  expect(panesRefreshed()).toEqual(['p0', 'p1', 'p2', 'p3'])
  await waitFor(() => page.sent.filter(isHistory).length === loads + 4)

  page.push(GRID_TOPICS.command, { op: 'maximize', pane: 'p1' })
  await settle(100)
  refresh.mockClear()
  page.socket(sid, FEED_OPEN)
  expect(panesRefreshed()).toEqual(['p1'])
  expect(page.errors()).toEqual([])
})

test("maximizing p1 lets p0's subscription go and stops its polls; restoring p0 subscribes again, refreshes it once at once, and its builder goes on from its own bar, so its next bucket is provisional", async () => {
  fastPolls()
  const refresh = jest.spyOn(DataLoadingController.prototype, 'refresh')
  const pushes = jest.spyOn(DataLoadingController.prototype, 'pushBar')
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fourPaneInit() as unknown as JSONValue)
  await waitFor(page.ready)
  const sid = await openSocket(page)
  const p0 = page.cell('p0').widget.dataController
  const niftyAsked = () =>
    page.sent.filter((m) => isHistory(m) && historyOf(m)?.symbol === 'NIFTY').length
  /** p0's last pushed bar and its meta. */
  const lastPush = () => pushes.mock.calls.filter((_, i) => pushes.mock.contexts[i] === p0).at(-1)
  const t = bucketNow()
  // p0 has streamed its bucket: its builder saw the bar's ticks
  page.socket(sid, tickAt(26100, t + 1), tickAt(26101, t + 2))
  await waitFor(() => p0?.bars().at(-1)?.close === 26101)
  expect(actionsFor(page, 'NIFTY')).toEqual(['subscribe'])

  page.push(GRID_TOPICS.command, { op: 'maximize', pane: 'p1' })
  expect(actionsFor(page, 'NIFTY')).toEqual(['subscribe', 'unsubscribe'])
  await settle(50)
  const asked = niftyAsked()
  await settle(400)
  expect(niftyAsked()).toBe(asked)

  refresh.mockClear()
  page.push(GRID_TOPICS.command, { op: 'maximize', pane: null })
  expect(actionsFor(page, 'NIFTY')).toEqual(['subscribe', 'unsubscribe', 'subscribe'])
  expect(refresh.mock.contexts.filter((c) => c === p0)).toHaveLength(1)
  await waitFor(() => niftyAsked() > asked)
  // a tick in the same bucket goes on from the builder's own bar (the web's reseed on its open)
  page.socket(sid, tickAt(26099, t + 20))
  await waitFor(() => p0?.bars().at(-1)?.close === 26099)
  expect(lastPush()?.[0]).toMatchObject({ time: t, open: 26100, high: 26101, low: 26099 })
  expect(lastPush()?.[1]).toBeUndefined()

  // hidden and shown again: the next bucket's first tick is not its true open
  page.push(GRID_TOPICS.command, { op: 'maximize', pane: 'p1' })
  page.push(GRID_TOPICS.command, { op: 'maximize', pane: null })
  page.socket(sid, tickAt(26102, t + 300))
  await waitFor(() => p0?.bars().at(-1)?.time === t + 300)
  expect(lastPush()?.[0]).toMatchObject({ time: t + 300, open: 26102 })
  expect(lastPush()?.[1]).toEqual({ provisional: true })
  expect(page.errors()).toEqual([])
})

test('two panes on one instrument share one subscription on the page socket, Depth 5 for a tradeable as the web: one subscribe, held while either is live, and a tick reaches both', async () => {
  const init = fixtureGridInit()
  const ws = clone(init.workspace) as Obj & { panes: Obj[] }
  // p0 on INFY too, at its own 5m (p1 is INFY 15m)
  ws.panes[0] = { ...ws.panes[0], symbol: 'INFY', exchange: 'NSE' }
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, { ...init, workspace: ws } as unknown as JSONValue)
  await waitFor(page.ready)
  const sid = await openSocket(page)
  await settle(100)
  expect(sends(page).filter((d) => d.includes('"INFY"'))).toEqual([
    JSON.stringify({
      action: 'subscribe',
      symbol: 'INFY',
      exchange: 'NSE',
      mode: 3,
      depth: 5,
      depth_level: 5,
    }),
  ])
  page.push(GRID_TOPICS.command, { op: 'maximize', pane: 'p0' })
  page.push(GRID_TOPICS.command, { op: 'maximize', pane: null })
  expect(actionsFor(page, 'INFY')).toEqual(['subscribe'])

  // the book's price is the tick, with the frame's own time
  page.socket(sid, {
    type: 'market_data',
    symbol: 'INFY',
    exchange: 'NSE',
    mode: 3,
    data: {
      ltp: 1612.5,
      timestamp: Math.floor(Date.now() / 1000),
      depth: { buy: [{ price: 1612.4, quantity: 3 }], sell: [{ price: 1612.6, quantity: 1 }] },
    },
  })
  const closes = () =>
    page
      .grid()
      .cells()
      .map((c) => c.widget.dataController?.bars().at(-1)?.close)
  await waitFor(() => closes().every((c) => c === 1612.5))

  page.push(GRID_TOPICS.visible, false)
  expect(actionsFor(page, 'INFY')).toEqual(['subscribe', 'unsubscribe'])
  expect(page.errors()).toEqual([])
})

// Review of the backfill (finding 1): each pane's candles take only the ticks of its own exchange,
// as the web's terminal matches a frame's symbol and exchange (liveCandles.ts `matches`).
test('two panes on one symbol on different exchanges: a tick for one exchange moves that pane alone', async () => {
  const init = fixtureGridInit()
  const ws = clone(init.workspace) as Obj & { panes: Obj[] }
  // p0 on INFY at BSE; p1 is INFY at NSE
  ws.panes[0] = { ...ws.panes[0], symbol: 'INFY', exchange: 'BSE' }
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, { ...init, workspace: ws } as unknown as JSONValue)
  await waitFor(page.ready)
  expect([page.cell('p0').widget.exchange(), page.cell('p1').widget.exchange()]).toEqual([
    'BSE',
    'NSE',
  ])
  const sid = await openSocket(page)
  await waitFor(() => sends(page).filter((d) => d.includes('"INFY"')).length === 2)
  const close = (id: string) => page.cell(id).widget.dataController?.bars().at(-1)?.close
  const book = (exchange: string, ltp: number) => ({
    type: 'market_data',
    symbol: 'INFY',
    exchange,
    mode: 3,
    data: { ltp, timestamp: Math.floor(Date.now() / 1000) },
  })
  page.socket(sid, book('BSE', 1611.25))
  await waitFor(() => close('p0') === 1611.25)
  await settle(50)
  expect(close('p1')).not.toBe(1611.25)
  page.socket(sid, book('NSE', 1612.5))
  await waitFor(() => close('p1') === 1612.5)
  await settle(50)
  expect(close('p0')).toBe(1611.25)
  expect(page.errors()).toEqual([])
})

test("a pane's forming bar after a poll is its builder's reconciled with history's: the builder's open, the union of high and low, the ticks' close, the larger volume", async () => {
  fastPolls()
  const t = bucketNow()
  const before = { timestamp: t - 300, open: 99, high: 100, low: 98, close: 100, volume: 800 }
  let forming = { timestamp: t, open: 100, high: 101, low: 99, close: 100.5, volume: 1_000 }
  const page = await mountGrid({
    answer: (m) => (isHistory(m) ? ok([before, forming]) : undefined),
  })
  page.push(GRID_TOPICS.init, NIFTY_ONLY)
  await waitFor(page.ready)
  const controller = page.grid().cells()[0]?.widget.dataController
  const sid = await openSocket(page)
  page.socket(sid, tickAt(102, t + 10))
  await waitFor(() => controller?.bars().at(-1)?.close === 102)
  forming = { timestamp: t, open: 100.2, high: 101.5, low: 98.5, close: 101, volume: 1_500 }
  await waitFor(() => controller?.bars().at(-1)?.volume === 1_500)
  await settle(250)
  expect(controller?.bars().at(-1)).toEqual({
    time: t,
    open: 100,
    high: 102,
    low: 98.5,
    close: 102,
    volume: 1_500,
  })
  expect(page.paneEvents()).toEqual([])
})

test("a study recomputes after a repair: a closed bar history corrects, and the forming bar's reconciled open, are its input", async () => {
  registerIndicator({
    id: 'test:open-close',
    name: 'Open and close',
    placement: 'onchart',
    inputs: [],
    plots: [
      { key: 'o', type: 'line' },
      { key: 'c', type: 'line' },
    ],
    calc: (bars: Bar[]) => ({ o: bars.map((b) => b.open), c: bars.map((b) => b.close) }),
  } as never)
  fastPolls()
  const t = bucketNow()
  let closed = { timestamp: t - 300, open: 99, high: 101, low: 98, close: 100, volume: 800 }
  let forming = { timestamp: t, open: 100, high: 101, low: 99, close: 100.5, volume: 1_000 }
  const page = await mountGrid({
    answer: (m) => (isHistory(m) ? ok([closed, forming]) : undefined),
  })
  page.push(GRID_TOPICS.init, NIFTY_ONLY)
  await waitFor(page.ready)
  const cell = page.grid().cells()[0] as ChartGridCell
  const sid = await openSocket(page)
  const study = cell.widget.chart.addIndicator('test:open-close')
  const at = (key: 'o' | 'c', back: number) => {
    const v = study.values()[key] ?? []
    return v[v.length - back]
  }
  await waitFor(() => at('c', 2) === 100)
  page.socket(sid, tickAt(102, t + 10))
  closed = { ...closed, close: 100.4, high: 101.2 }
  forming = { ...forming, open: 100.2 }
  await waitFor(() => at('c', 2) === 100.4)
  // the forming bar keeps the builder's open, and its close is the tick's
  await waitFor(() => at('c', 1) === 102)
  expect(at('o', 1)).toBe(100)
  expect(page.errors()).toEqual([])
})

// ── the first load reaches back as OpenAlgo web does (task 7c, ruling M2-R15) ──────────────────
// openalgo-charts asks for `lookbackBars` times the interval in clock time, which at 09:50 IST on a
// Tuesday leaves a 15m chart 78 bars: HalfTrend's ATR 100 never fills and only its level lines draw.
// The web loads `lookbackDays(interval)` calendar days, and so does the first load of each pane.

/** Tuesday 1 December 2026, 09:50 IST: the owner's TV when this was found. */
const OWNER_0950 = '2026-12-01T04:20:00Z'
const FUT = { exchange: 'NFO', symbol: 'NIFTY29DEC26FUT' }

/** A server with 15m session bars (09:15 to 15:15 opens, Monday to Friday) for the IST dates asked,
 *  none after the clock. A swinging price, so a study has trends to flip between. */
function futuresHistory(m: DomToNative): DomReply | undefined {
  if (!isHistory(m)) return undefined
  const { start_date, end_date } = bodyOf(m)
  const rows: Array<Record<string, number>> = []
  const first = Date.parse(`${start_date}T00:00:00Z`) / 1000
  const last = Date.parse(`${end_date}T00:00:00Z`) / 1000
  for (let day = first; day <= last; day += 86_400) {
    const weekday = new Date(day * 1000).getUTCDay()
    if (weekday === 0 || weekday === 6) continue
    for (let k = 0; k < 25; k++) {
      const t = day + 9 * 3600 + 15 * 60 + 900 * k - 19_800
      if (t > Date.now() / 1000) continue
      const phase = (day / 86_400) * 25 + k
      const close = 26000 + 350 * Math.sin(phase / 9) + 40 * Math.sin(phase / 2.3)
      rows.push({
        timestamp: t,
        open: close - 5,
        high: close + 25,
        low: close - 25,
        close,
        volume: 100,
      })
    }
  }
  return ok(rows as unknown as JSONValue)
}

// ── the bar countdown outside the session (task 11a) ──────────────────────────────────────────
// The owner's TV at 20:19 IST on 1 December 2026: an NFO pane's price scale counted down to the
// close of a bar (00:10:22) in a session that had closed at 15:30. openalgo-charts 2.7.5 draws the
// countdown wherever it is switched on (`_barCountdownOptions` reads no calendar), so the page
// switches it off while the pane's market is closed and back on in session, through the chart's
// published `setAxisChromeOptions`, only on a pane whose countdown the web turned on.

/** Whether the pane's price scale counts down to its bar's close. */
const countdownOn = (page: Page, id: string) =>
  page.cell(id).widget.chart.axisChromeOptions().barCountdown === true
/** The fixture with the web's countdown on in p0's chart state (as /trading saves it). */
function countdownInit(): JSONValue {
  const init = fixtureGridInit()
  const ws = clone(init.workspace) as Obj & { panes: Array<Obj & { id: string; chart: Obj }> }
  const p0 = ws.panes.find((p) => p.id === 'p0') as Obj & { chart: Obj }
  p0.chart.axisChrome = { sessionClock: false, barCountdown: true }
  return { ...init, workspace: ws } as unknown as JSONValue
}

test("the web's bar countdown shows only while the pane's market is in session: off before the open, on at the open, off after the close (task 11a)", async () => {
  setClock(PRE_OPEN)
  fastPolls()
  const page = await mountGrid({ answer: sessionHistory })
  page.push(GRID_TOPICS.init, countdownInit())
  await waitFor(page.ready)
  // 08:25 IST: NSE is closed; p1's countdown was never on
  expect([countdownOn(page, 'p0'), countdownOn(page, 'p1')]).toEqual([false, false])
  // 09:15:01 IST: the session opens, and the web's countdown is back on p0 alone
  setClock('2026-12-01T03:45:01Z')
  await waitFor(() => countdownOn(page, 'p0'))
  expect(countdownOn(page, 'p1')).toBe(false)
  // 15:30:01 IST: the close
  setClock('2026-12-01T10:00:01Z')
  await waitFor(() => !countdownOn(page, 'p0'))
  expect(countdownOn(page, 'p1')).toBe(false)
  expect(page.errors()).toEqual([])
})

test("in the session the web's countdown stays as the web set it, from its chart state or its pane settings (task 11a)", async () => {
  const init = countdownInit() as unknown as GridInit
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, {
    ...init,
    settings: { p1: { 'axisChrome.barCountdown': true } },
  } as unknown as JSONValue)
  await waitFor(page.ready)
  await settle(100)
  expect([countdownOn(page, 'p0'), countdownOn(page, 'p1')]).toEqual([true, true])
})

test("a snapshot taken while the market is closed keeps the web's countdown on, so the TV's kept chart counts down in the next session (task 11a)", async () => {
  setClock(PRE_OPEN)
  const page = await mountGrid({ answer: sessionHistory })
  page.push(GRID_TOPICS.init, countdownInit())
  await waitFor(page.ready)
  expect(countdownOn(page, 'p0')).toBe(false)
  // a change on the TV before the open: the snapshot the TV keeps (task 10)
  page.push(GRID_TOPICS.command, { op: 'chartType', pane: 'p0', chartType: 'area' })
  await waitFor(() => snapshots(page).length === 1, 4_000)
  type SnapPane = { id: string; chart: { axisChrome?: { barCountdown?: boolean } } }
  const panes = (snapshots(page)[0] as { panes: SnapPane[] }).panes
  expect(panes.find((p) => p.id === 'p0')?.chart.axisChrome?.barCountdown).toBe(true)
  expect(panes.find((p) => p.id === 'p1')?.chart.axisChrome?.barCountdown).not.toBe(true)
  // the chart on screen still has it off
  expect(countdownOn(page, 'p0')).toBe(false)
}, 20_000)

/** One NFO NIFTY29DEC26FUT pane at 15m, on the fallback desk, with the server offering 15m. */
const FUT_ONLY = fixtureGridInit({
  source: 'none',
  workspace: null,
  settings: {},
  drawings: {},
  setup: null,
  intervals: ['15m'],
  fallback: FUT,
  calendars: { NSE, NFO: NSE },
}) as unknown as JSONValue

/** The web's HalfTrend: amplitude 2, channel deviation 2, ATR period 100. */
const HALFTREND_WEB = { amplitude: 2, channelDeviation: 2, atrPeriod: 100 }
const count = (xs: readonly (number | null | undefined)[] | undefined) =>
  (xs ?? []).filter((x) => x !== null && x !== undefined).length

test("the first load of a 15m pane asks the web's 60 days, and HalfTrend at the web's settings draws its channel, fills and labels", async () => {
  setClock(OWNER_0950)
  const page = await mountGrid({ answer: futuresHistory })
  page.push(GRID_TOPICS.init, FUT_ONLY)
  await waitFor(page.ready)
  const first = histories(page)[0] as DomToNative
  expect(historyOf(first)).toMatchObject({ ...FUT, interval: '15m' })
  expect(bodyOf(first)).toMatchObject({ start_date: '2026-10-02', end_date: '2026-12-01' })

  const cell = page.grid().cells()[0] as ChartGridCell
  const bars = cell.widget.dataController?.bars() ?? []
  expect(bars.length).toBeGreaterThan(900)
  const study = cell.widget.chart.addIndicator('halftrend', HALFTREND_WEB)
  const v = study.values()
  expect(count(v.atrHigh)).toBeGreaterThan(0)
  expect(count(v.atrLow)).toBeGreaterThan(0)
  const fillPoints = (v.up ?? []).filter(
    (x, i) => x !== null && v.atrLow?.[i] !== null && v.atrLow?.[i] !== undefined,
  ).length
  expect(fillPoints).toBeGreaterThan(0)
  // each Buy or Sell label hangs off one of these signals
  expect(count(v.buySignal) + count(v.sellSignal)).toBeGreaterThan(0)
  expect(page.errors()).toEqual([])
})

const dayNumber = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000

test("a refresh and a scroll-back after ready keep the library's own windows, not the web's", async () => {
  setClock(OWNER_0950)
  const page = await mountGrid({ answer: futuresHistory })
  page.push(GRID_TOPICS.init, FUT_ONLY)
  await waitFor(page.ready)
  const controller = page.grid().cells()[0]?.widget.dataController
  const loaded = controller?.bars().length ?? 0
  const oldest = controller?.bars()[0]?.time ?? 0
  const asked = histories(page).length

  await act(async () => {
    await controller?.refresh()
  })
  const refresh = histories(page).slice(asked)
  expect(refresh.length).toBeGreaterThan(0)
  // the tail: yesterday at the earliest
  for (const m of refresh) expect(bodyOf(m).start_date >= '2026-11-30').toBe(true)

  const beforeMore = histories(page).length
  await act(async () => {
    await controller?.loadMore()
  })
  const more = histories(page).slice(beforeMore)
  expect(more.length).toBeGreaterThan(0)
  expect(controller?.bars().length).toBeGreaterThan(loaded)
  expect(controller?.bars()[0]?.time).toBeLessThan(oldest)
  // one library page back from the oldest bar: days, not another 60
  for (const m of more) {
    const { start_date, end_date } = bodyOf(m)
    expect(dayNumber(end_date) - dayNumber(start_date)).toBeLessThanOrEqual(8)
  }
})

test('a symbol change in the pane widens its first load again, and so does an interval change', async () => {
  setClock(OWNER_0950)
  const page = await mountGrid({ answer: futuresHistory })
  page.push(
    GRID_TOPICS.init,
    fixtureGridInit({
      source: 'none',
      workspace: null,
      settings: {},
      drawings: {},
      setup: null,
      intervals: ['5m', '15m'],
      fallback: FUT,
      calendars: { NSE, NFO: NSE },
    }) as unknown as JSONValue,
  )
  await waitFor(page.ready)
  const widget = (page.grid().cells()[0] as ChartGridCell).widget
  // opened on 5m: the web's 30 days
  expect(bodyOf(histories(page)[0] as DomToNative).start_date).toBe('2026-11-01')

  const asked = histories(page).length
  await act(async () => {
    widget.setSymbol('BANKNIFTY29DEC26FUT', 'NFO')
  })
  await waitFor(() => histories(page).length > asked)
  const changed = histories(page)[asked] as DomToNative
  expect(historyOf(changed)).toMatchObject({ symbol: 'BANKNIFTY29DEC26FUT', interval: '5m' })
  expect(bodyOf(changed).start_date).toBe('2026-11-01')

  const next = histories(page).length
  await act(async () => {
    widget.setInterval('15m')
  })
  await waitFor(() => histories(page).length > next)
  const wider = histories(page)[next] as DomToNative
  expect(historyOf(wider)).toMatchObject({ symbol: 'BANKNIFTY29DEC26FUT', interval: '15m' })
  expect(bodyOf(wider).start_date).toBe('2026-10-02')
})

// ── the first view matches OpenAlgo web's (task 7c fix round 1) ─────────────────────────────────
// The web opens on the latest 120 bars with a 4-bar pad (terminal.ts VISIBLE_BARS, RIGHT_PAD_BARS,
// applyDefaultViewport), with at most 14 px a bar when there are fewer. A web setting such as
// `navigation.defaultVisibleBars` 0 ("all") clears the widget's own default spacing and fits every
// bar, which is how a 1,075-bar pane opened on the TV with candles a few pixels wide.

/** The WebView's size: the chart needs a plot width to have a view at all. */
function sizeCells() {
  jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200)
  jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500)
}
/** The web's setting that fits every bar, as a synced pane can carry it. */
function fitsAllBars() {
  const real = gridOptionsModule.gridOptions
  jest.spyOn(gridOptionsModule, 'gridOptions').mockImplementation((init, o) => ({
    ...real(init, o),
    navigation: { defaultVisibleBars: 0 },
  }))
}
const chartOf = (page: Page) => (page.grid().cells()[0] as ChartGridCell).widget.chart
/** The web's default window over `n` bars: the last 120 and a 4-bar pad. */
const webView = (n: number) => ({ from: n - 1 + 4 - 120, to: n - 1 + 4 })
const near = (a: { from: number; to: number }, b: { from: number; to: number }) => {
  expect(a.from).toBeCloseTo(b.from, 1)
  expect(a.to).toBeCloseTo(b.to, 1)
}

describe.each([
  ['the widget default spacing', () => {}],
  ['a web setting that fits all bars', fitsAllBars],
])('the first view with %s', (_name, setting) => {
  test('opens on the latest 120 bars and a 4-bar pad', async () => {
    setClock(OWNER_0950)
    sizeCells()
    setting()
    const page = await mountGrid({ answer: futuresHistory })
    page.push(GRID_TOPICS.init, FUT_ONLY)
    await waitFor(page.ready)
    const n = chartOf(page).primaryBars().length
    expect(n).toBeGreaterThan(900)
    near(chartOf(page).getVisibleLogicalRange(), webView(n))
  })

  test('with fewer than 120 bars a bar is at most 14 px wide', async () => {
    setClock(OWNER_0950)
    sizeCells()
    setting()
    const few = (m: DomToNative) => {
      const r = futuresHistory(m)
      if (r === undefined || r.body === null) return r
      const data = (r.body as { data: unknown[] }).data
      return ok(data.slice(-40) as JSONValue)
    }
    const page = await mountGrid({ answer: few })
    page.push(GRID_TOPICS.init, FUT_ONLY)
    await waitFor(page.ready)
    expect(chartOf(page).primaryBars().length).toBe(40)
    expect(chartOf(page).timeScale.barSpacing).toBeLessThanOrEqual(14)
  })
})

test('a refresh, a scroll-back and a zoom keep the view; a symbol or interval change opens the default again', async () => {
  setClock(OWNER_0950)
  sizeCells()
  fitsAllBars()
  const page = await mountGrid({ answer: futuresHistory })
  page.push(
    GRID_TOPICS.init,
    fixtureGridInit({
      source: 'none',
      workspace: null,
      settings: {},
      drawings: {},
      setup: null,
      intervals: ['5m', '15m'],
      fallback: FUT,
      calendars: { NSE, NFO: NSE },
    }) as unknown as JSONValue,
  )
  await waitFor(page.ready)
  const cell = page.grid().cells()[0] as ChartGridCell
  const chart = cell.widget.chart
  const controller = cell.widget.dataController
  const n = () => chart.primaryBars().length
  near(chart.getVisibleLogicalRange(), webView(n()))

  // the remote's zoom
  chart.timeScale.setBarSpacing(20)
  const zoomed = chart.getVisibleLogicalRange()
  await act(async () => {
    await controller?.refresh()
  })
  expect(chart.timeScale.barSpacing).toBeCloseTo(20, 1)
  near(chart.getVisibleLogicalRange(), zoomed)

  // scrolling back loads older bars; the view stays on the bars it showed
  const first = chart.primaryBars()[0]?.time ?? 0
  await act(async () => {
    await controller?.loadMore()
  })
  expect(chart.primaryBars()[0]?.time).toBeLessThan(first)
  expect(chart.timeScale.barSpacing).toBeCloseTo(20, 1)

  // a symbol change, and an interval change, each open the default view
  const asked = histories(page).length
  await act(async () => {
    cell.widget.setSymbol('BANKNIFTY29DEC26FUT', 'NFO')
  })
  await waitFor(() => histories(page).length > asked && n() > 120)
  await settle(50)
  near(chart.getVisibleLogicalRange(), webView(n()))
  chart.timeScale.setBarSpacing(20)
  const again = histories(page).length
  await act(async () => {
    cell.widget.setInterval('15m')
  })
  await waitFor(() => histories(page).length > again && n() > 120)
  await settle(50)
  near(chart.getVisibleLogicalRange(), webView(n()))
})

// ── the remote inside a pane, and the chart tools (task 8, rulings M2-R16 and M2-R17) ──────────
// Native sends pan, zoom and fit for the pane the remote is in, or the active one (the toolbar's
// Zoom in, Zoom out and Reset view); the page moves that pane's window and no other. Grid lines
// are the TV's for every pane at once, kept on the TV, and on screen before the first frame.

const rangeOf = (page: Page, id: string) => page.cell(id).widget.chart.getVisibleLogicalRange()
/**
 * The shared example with its panes' windows not linked. Its own `sync` links every pane's
 * viewport, as the web's grid does: there a pan of one pane moves the other too.
 */
function unlinkedInit(): JSONValue {
  const init = fixtureGridInit()
  const ws = clone(init.workspace) as Obj
  ws.sync = { ...(ws.sync as Obj), viewport: false }
  return { ...init, workspace: ws } as unknown as JSONValue
}
const spanOf = (r: { from: number; to: number }) => r.to - r.from
const linesOf = (page: Page) =>
  page
    .grid()
    .cells()
    .map((c) => {
      const { vertLines, horzLines } = c.widget.chart.gridOptions()
      return { id: c.id, vertLines, horzLines }
    })

test("pan left moves p0's window 20% and leaves p1's", async () => {
  setClock(OWNER_0950)
  sizeCells()
  const page = await mountGrid({ answer: futuresHistory })
  page.push(GRID_TOPICS.init, unlinkedInit())
  await waitFor(page.ready)
  const p0 = rangeOf(page, 'p0')
  const p1 = rangeOf(page, 'p1')
  const step = 0.2 * spanOf(p0)
  expect(step).toBeGreaterThan(1)

  page.push(GRID_TOPICS.command, { op: 'pan', pane: 'p0', dir: -1 })
  near(rangeOf(page, 'p0'), { from: p0.from - step, to: p0.to - step })
  near(rangeOf(page, 'p1'), p1)
  page.push(GRID_TOPICS.command, { op: 'pan', pane: 'p0', dir: 1 })
  near(rangeOf(page, 'p0'), p0)
  // p1's own pan moves p1 alone
  page.push(GRID_TOPICS.command, { op: 'pan', pane: 'p1', dir: 1 })
  near(rangeOf(page, 'p1'), { from: p1.from + 0.2 * spanOf(p1), to: p1.to + 0.2 * spanOf(p1) })
  near(rangeOf(page, 'p0'), p0)
  expect(page.errors()).toEqual([])
})

test("with the web's viewport link the other pane follows a pan, as it does on the web", async () => {
  setClock(OWNER_0950)
  sizeCells()
  const page = await mountGrid({ answer: futuresHistory })
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  const p1 = rangeOf(page, 'p1')
  page.push(GRID_TOPICS.command, { op: 'pan', pane: 'p0', dir: -1 })
  expect(rangeOf(page, 'p1').to).toBeLessThan(p1.to - 1)
  expect(page.errors()).toEqual([])
})

test('three quick pans past the oldest bar ask one older page; once it lands the next pan may ask again', async () => {
  setClock(OWNER_0950)
  sizeCells()
  const more = jest.spyOn(DataLoadingController.prototype, 'loadMore')
  const page = await mountGrid({ answer: futuresHistory })
  page.push(GRID_TOPICS.init, FUT_ONLY)
  await waitFor(page.ready)
  const id = page.grid().cells()[0]?.id as string
  const chart = chartOf(page)
  const oldest = chart.primaryBars()[0]?.time ?? 0
  const older = () => histories(page).filter((m) => bodyOf(m).start_date < '2026-10-02')
  // 30 bars from the first: the first pan of 20% of 124 bars passes the 10-bar edge
  chart.setVisibleLogicalRange({ from: 30, to: 154 })
  more.mockClear()

  for (let i = 0; i < 3; i++) page.push(GRID_TOPICS.command, { op: 'pan', pane: id, dir: -1 })
  expect(more).toHaveBeenCalledTimes(1)
  await waitFor(() => (chart.primaryBars()[0]?.time ?? oldest) < oldest)
  await settle()
  expect(older()).toHaveLength(1)
  // the window stays on the bars it showed, now a pan and more from the new first bar: a pan
  // asks nothing
  const shown = chart.getVisibleLogicalRange()
  expect(shown.from - 0.2 * spanOf(shown)).toBeGreaterThanOrEqual(10)
  more.mockClear()
  page.push(GRID_TOPICS.command, { op: 'pan', pane: id, dir: -1 })
  expect(more).not.toHaveBeenCalled()

  // the page landed: back at the edge, the next pan asks for the next page
  chart.setVisibleLogicalRange({ from: 30, to: 154 })
  page.push(GRID_TOPICS.command, { op: 'pan', pane: id, dir: -1 })
  expect(more).toHaveBeenCalledTimes(1)
  await waitFor(() => older().length === 2)
  expect(page.errors()).toEqual([])
})

test('an older page that fails is said once as an error of that pane; the pane keeps its candles and its status', async () => {
  setClock(OWNER_0950)
  sizeCells()
  const failingOlder = (m: DomToNative) =>
    isHistory(m) && bodyOf(m).start_date < '2026-10-02' ? BAD_GATEWAY : futuresHistory(m)
  const page = await mountGrid({ answer: failingOlder })
  page.push(GRID_TOPICS.init, FUT_ONLY)
  await waitFor(page.ready)
  const id = page.grid().cells()[0]?.id as string
  const bars = chartOf(page).primaryBars().length
  chartOf(page).setVisibleLogicalRange({ from: 5, to: 129 })
  page.push(GRID_TOPICS.command, { op: 'pan', pane: id, dir: -1 })
  await waitFor(() => page.errors().length > 0)
  expect(page.events().filter((e) => e.name === 'error')).toEqual([
    {
      v: 1,
      kind: 'event',
      name: 'error',
      message: expect.stringMatching(/^Could not load older history for NIFTY29DEC26FUT 15m/),
      pane: id,
    },
  ])
  expect(chartOf(page).primaryBars()).toHaveLength(bars)
  expect(page.paneEvents()).toEqual([])
})

test('zoom in narrows p0 around its right edge; zoom out widens it back', async () => {
  setClock(OWNER_0950)
  sizeCells()
  const page = await mountGrid({ answer: futuresHistory })
  page.push(GRID_TOPICS.init, unlinkedInit())
  await waitFor(page.ready)
  const r = rangeOf(page, 'p0')
  const p1 = rangeOf(page, 'p1')
  page.push(GRID_TOPICS.command, { op: 'zoom', pane: 'p0', dir: 1 })
  near(rangeOf(page, 'p0'), { from: r.to - spanOf(r) / 1.25, to: r.to })
  page.push(GRID_TOPICS.command, { op: 'zoom', pane: 'p0', dir: -1 })
  near(rangeOf(page, 'p0'), r)
  page.push(GRID_TOPICS.command, { op: 'zoom', pane: 'p0', dir: -1 })
  near(rangeOf(page, 'p0'), { from: r.to - spanOf(r) * 1.25, to: r.to })
  near(rangeOf(page, 'p1'), p1)
  expect(page.errors()).toEqual([])
})

test("fit returns p0 to its default view: the web's 120 bars and 4-bar pad, the price scale on auto", async () => {
  setClock(OWNER_0950)
  sizeCells()
  // the synced setting with which the library's own reset fits every bar
  fitsAllBars()
  const page = await mountGrid({ answer: futuresHistory })
  page.push(GRID_TOPICS.init, FUT_ONLY)
  await waitFor(page.ready)
  const id = page.grid().cells()[0]?.id as string
  const chart = chartOf(page)
  const n = chart.primaryBars().length
  expect(n).toBeGreaterThan(120)
  page.push(GRID_TOPICS.command, { op: 'zoom', pane: id, dir: 1 })
  page.push(GRID_TOPICS.command, { op: 'zoom', pane: id, dir: 1 })
  page.push(GRID_TOPICS.command, { op: 'pan', pane: id, dir: -1 })
  chart.setAutoScale(false)
  expect(chart.priceAxisState(0)?.autoFit).toBe(false)
  expect(spanOf(chart.getVisibleLogicalRange())).toBeLessThan(100)

  page.push(GRID_TOPICS.command, { op: 'fit', pane: id })
  near(chart.getVisibleLogicalRange(), webView(n))
  expect(chart.priceAxisState(0)?.autoFit).toBe(true)
  expect(page.errors()).toEqual([])
})

test('a pan or zoom with no direction the page knows, or grid lines that are not on or off, is refused', async () => {
  for (const bad of [
    { op: 'pan', pane: 'p0', dir: 5 },
    { op: 'pan', pane: 'p0', dir: 0 },
    { op: 'zoom', pane: 'p0' },
    { op: 'gridLines', on: 'off' },
    { op: 'gridLines' },
  ]) {
    expect([bad, isGridCommand(bad)]).toEqual([bad, false])
  }
  for (const good of [
    { op: 'pan', pane: 'p0', dir: -1 },
    { op: 'zoom', pane: 'p0', dir: 1 },
    { op: 'fit', pane: 'p0' },
    { op: 'gridLines', on: false },
  ]) {
    expect([good, isGridCommand(good)]).toEqual([good, true])
  }
  // on the page: reported as its error, and nothing moves
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, NIFTY_ONLY)
  await waitFor(page.ready)
  const id = page.grid().cells()[0]?.id as string
  const before = page.grid().cells()[0]?.widget.chart.getVisibleLogicalRange()
  page.push(GRID_TOPICS.command, { op: 'pan', pane: id, dir: 5 })
  await settle()
  expect(page.errors()).toEqual(['openalgo-tv: grid.command is not a GridCommand'])
  expect(page.grid().cells()[0]?.widget.chart.getVisibleLogicalRange()).toEqual(before)
})

test("without a TV choice each pane keeps the web's grid lines, and ready says they show", async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  expect(linesOf(page)).toEqual([
    { id: 'p0', vertLines: false, horzLines: true },
    { id: 'p1', vertLines: true, horzLines: true },
  ])
  expect(page.info().gridLines).toBe(true)
})

test('Grid lines off hides the lines of every pane at once, and on shows them all', async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fourPaneInit() as unknown as JSONValue)
  await waitFor(page.ready)
  const before = page.events().length
  page.push(GRID_TOPICS.command, { op: 'gridLines', on: false })
  expect(linesOf(page)).toEqual(
    ['p0', 'p1', 'p2', 'p3'].map((id) => ({ id, vertLines: false, horzLines: false })),
  )
  page.push(GRID_TOPICS.command, { op: 'gridLines', on: true })
  // p0's web setting had its vertical lines off: the TV's choice is for both, on every pane
  expect(linesOf(page)).toEqual(
    ['p0', 'p1', 'p2', 'p3'].map((id) => ({ id, vertLines: true, horzLines: true })),
  )
  // nothing to tell native: the choice is its own
  expect(page.events().slice(before)).toEqual([])
})

test("the TV's choice in grid.init is on every pane before the first frame paints, and ready says so", async () => {
  // every frame the page asks for, up to ready: each pane's grid lines as that frame paints
  const frames: Array<ReturnType<typeof linesOf>> = []
  let page: Page | null = null
  const raf = window.requestAnimationFrame.bind(window)
  jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) =>
    raf((t) => {
      if (page !== null && grids.mock.results.length > 0 && page.ready() === undefined) {
        frames.push(linesOf(page))
      }
      cb(t)
    }),
  )
  page = await mountGrid()
  page.push(GRID_TOPICS.init, {
    ...(fixtureGridInit() as object),
    gridLines: false,
  } as unknown as JSONValue)
  await waitFor(page.ready)
  expect(frames.length).toBeGreaterThan(0)
  for (const frame of frames) {
    expect(frame).toEqual([
      { id: 'p0', vertLines: false, horzLines: false },
      { id: 'p1', vertLines: false, horzLines: false },
    ])
  }
  expect(page.info().gridLines).toBe(false)
  // the grid was built with them off, before the web's workspace and settings landed
  expect(grids.mock.calls.at(-1)?.[1]).toMatchObject({
    grid: { vertLines: false, horzLines: false },
  })

  // on for every pane, over the web's p0 setting
  const shown = await mountGrid()
  shown.push(GRID_TOPICS.init, {
    ...(fixtureGridInit() as object),
    gridLines: true,
  } as unknown as JSONValue)
  await waitFor(shown.ready)
  expect(linesOf(shown)).toEqual([
    { id: 'p0', vertLines: true, horzLines: true },
    { id: 'p1', vertLines: true, horzLines: true },
  ])
})

test("a layout change keeps the TV's grid lines on the panes it makes", async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, { ...(NIFTY_ONLY as object), gridLines: false } as JSONValue)
  await waitFor(page.ready)
  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '2x2' })
  expect(page.grid().cells()).toHaveLength(4)
  expect(linesOf(page).map(({ vertLines, horzLines }) => vertLines || horzLines)).toEqual([
    false,
    false,
    false,
    false,
  ])
  // switched on later: the same for a layout made after it
  page.push(GRID_TOPICS.command, { op: 'gridLines', on: true })
  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '1x1' })
  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '1x2' })
  expect(linesOf(page).map(({ vertLines, horzLines }) => vertLines && horzLines)).toEqual([
    true,
    true,
  ])
  expect(page.errors()).toEqual([])
})

// ── the pane menu's changes (task 9a, rulings M2-R14 and M2-R18) ───────────────────────────────

/** The page's `pane` events for one pane, in order. */
const paneEventsOf = (page: Awaited<ReturnType<typeof mountGrid>>, id: string) =>
  page.paneEvents().filter((p) => p.id === id)
/** The page's snapshots, in order. */
const snapshots = (page: Awaited<ReturnType<typeof mountGrid>>) =>
  page.events().flatMap((e) => (e.name === 'snapshot' ? [e.workspace] : []))
/** What p0 of the shared example shows, as its pane event and ready name it. */
const p0Shows = (page: Awaited<ReturnType<typeof mountGrid>>) => {
  const w = page.cell('p0').widget
  return [w.symbol(), w.interval(), w.chartType(), w.chart.indicators().map((i) => i.indicatorId)]
}

test('symbol RELIANCE NSE on p1 loads it and sends pane', async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  const p0 = p0Shows(page)
  const loads = page.sent.filter(isHistory).length
  page.push(GRID_TOPICS.command, {
    op: 'symbol',
    pane: 'p1',
    inst: { exchange: 'NSE', symbol: 'RELIANCE' },
  })
  expect(page.cell('p1').widget.symbol()).toBe('RELIANCE')
  expect(page.cell('p1').widget.exchange()).toBe('NSE')
  // at once: p1 as it is now, loading its new instrument
  expect(paneEventsOf(page, 'p1').at(-1)).toMatchObject({
    id: 'p1',
    symbol: 'RELIANCE',
    exchange: 'NSE',
    interval: '15m',
    status: 'loading',
  })
  // then its candles, and p1 ready
  await waitFor(() => paneEventsOf(page, 'p1').at(-1)?.status === 'ready')
  expect(paneEventsOf(page, 'p1').at(-1)?.symbol).toBe('RELIANCE')
  expect(
    page.sent
      .filter(isHistory)
      .slice(loads)
      .map((m) => historyOf(m)?.symbol),
  ).toContain('RELIANCE')
  // p0 is as it was, and nothing was said of it
  expect(p0Shows(page)).toEqual(p0)
  expect(paneEventsOf(page, 'p0')).toEqual([])
  expect(page.errors()).toEqual([])
})

test('interval 1h, chartType heikin-ashi, addStudy rsi, removeStudy j1 each change p1 only and send pane', async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  const p0 = p0Shows(page)
  const p1 = () => page.cell('p1').widget

  page.push(GRID_TOPICS.command, { op: 'interval', pane: 'p1', interval: '1h' })
  expect(p1().interval()).toBe('1h')
  expect(paneEventsOf(page, 'p1').at(-1)).toMatchObject({ interval: '1h', status: 'loading' })
  await waitFor(() => paneEventsOf(page, 'p1').at(-1)?.status === 'ready')

  page.push(GRID_TOPICS.command, { op: 'chartType', pane: 'p1', chartType: 'heikin-ashi' })
  expect(p1().chartType()).toBe('heikin-ashi')
  expect(paneEventsOf(page, 'p1').at(-1)).toMatchObject({
    chartType: 'heikin-ashi',
    status: 'ready',
  })

  page.push(GRID_TOPICS.command, { op: 'addStudy', pane: 'p1', indicatorId: 'rsi' })
  expect(studiesOf(paneEventsOf(page, 'p1').at(-1))).toEqual(['sma', 'rsi'])
  const rsi = paneEventsOf(page, 'p1')
    .at(-1)
    ?.studies.find((s) => s.indicatorId === 'rsi')
  // the study's settings the TV can change, as the menu shows them
  expect(rsi?.name).toBe(getIndicator('rsi').name)
  expect(rsi?.inputs).toContainEqual({
    key: 'length',
    label: 'Length',
    kind: 'number',
    value: 14,
    min: 1,
    max: 500,
    step: 1,
  })

  page.push(GRID_TOPICS.command, { op: 'removeStudy', pane: 'p1', instanceId: 'j1' })
  expect(studiesOf(paneEventsOf(page, 'p1').at(-1))).toEqual(['rsi'])
  expect(
    p1()
      .chart.indicators()
      .map((i) => i.indicatorId),
  ).toEqual(['rsi'])

  // p0 never moved, and nothing was said of it
  expect(p0Shows(page)).toEqual(p0)
  expect(paneEventsOf(page, 'p0')).toEqual([])
  expect(page.errors()).toEqual([])
})

test('a chart type the widget does not offer, a study it does not have or one not on the pane is refused, said once with its pane', async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  for (const command of [
    { op: 'chartType', pane: 'p1', chartType: 'footprint-3d' },
    { op: 'addStudy', pane: 'p1', indicatorId: 'no_such_study' },
    { op: 'removeStudy', pane: 'p1', instanceId: 'i2' },
    { op: 'interval', pane: 'p1', interval: '7x' },
  ] as JSONValue[]) {
    const n = page.events().length
    page.push(GRID_TOPICS.command, command)
    const said = page.events().slice(n)
    expect([command, said]).toEqual([
      command,
      [expect.objectContaining({ name: 'error', pane: 'p1', message: expect.any(String) })],
    ])
  }
  expect(page.cell('p1').widget.chartType()).toBe('line')
  expect(page.cell('p1').widget.interval()).toBe('15m')
  expect(
    page
      .cell('p1')
      .widget.chart.indicators()
      .map((i) => i.indicatorId),
  ).toEqual(['sma'])
})

test('studySettings on HalfTrend: amplitude 3 lands on the study and its pane event shows it; a key it does not have or a value out of range changes nothing', async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  page.push(GRID_TOPICS.command, { op: 'addStudy', pane: 'p1', indicatorId: 'halftrend' })
  const ht = page
    .cell('p1')
    .widget.chart.indicators()
    .find((i) => i.indicatorId === 'halftrend')
  if (ht === undefined) throw new Error('no HalfTrend on p1')
  const inputsOf = () =>
    paneEventsOf(page, 'p1')
      .at(-1)
      ?.studies.find((s) => s.instanceId === ht.id)?.inputs
  // every setting the TV can change: numbers, switches and colours, at the study's values
  expect(inputsOf()).toEqual([
    { key: 'amplitude', label: 'Amplitude', kind: 'number', value: 2, min: 1, max: 100, step: 1 },
    {
      key: 'channelDeviation',
      label: 'Channel Deviation',
      kind: 'number',
      value: 2,
      min: 0,
      max: 20,
      step: 0.1,
    },
    {
      key: 'atrPeriod',
      label: 'ATR Period',
      kind: 'number',
      value: 100,
      min: 1,
      max: 500,
      step: 1,
    },
    { key: 'showChannels', label: 'Show Channels', kind: 'boolean', value: true },
    { key: 'showSignals', label: 'Show Signals', kind: 'boolean', value: true },
    { key: 'showLabels', label: 'Show Buy/Sell Labels', kind: 'boolean', value: true },
    { key: 'upColor', label: 'Uptrend', kind: 'color', value: '#2962ff' },
    { key: 'downColor', label: 'Downtrend', kind: 'color', value: '#ef5350' },
  ])

  page.push(GRID_TOPICS.command, {
    op: 'studySettings',
    pane: 'p1',
    instanceId: ht.id,
    settings: { amplitude: 3, showLabels: false, upColor: '#26a69a' },
  })
  expect(ht.settings()).toMatchObject({ amplitude: 3, showLabels: false, upColor: '#26a69a' })
  expect(inputsOf()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ key: 'amplitude', value: 3 }),
      expect.objectContaining({ key: 'showLabels', value: false }),
      expect.objectContaining({ key: 'upColor', value: '#26a69a' }),
    ]),
  )
  expect(page.errors()).toEqual([])

  for (const settings of [
    { nope: 1 },
    { amplitude: 1000 },
    { showLabels: 'yes' },
    { upColor: 'blue' },
  ]) {
    const n = page.events().length
    page.push(GRID_TOPICS.command, { op: 'studySettings', pane: 'p1', instanceId: ht.id, settings })
    expect([settings, page.events().slice(n)]).toEqual([
      settings,
      [expect.objectContaining({ name: 'error', pane: 'p1' })],
    ])
  }
  expect(ht.settings()).toMatchObject({ amplitude: 3, showLabels: false, upColor: '#26a69a' })
})

/** An OpenScript-like study whose descriptor a compiler could have emitted oddly (task 9b, C4). */
function registerOdd() {
  registerIndicator({
    id: 'openscript:odd',
    name: 'Odd',
    placement: 'onchart',
    inputs: [
      // no label
      { key: 'length', type: 'number', default: 14 },
      // a choice with no options, and one whose option has no label
      { key: 'mode', type: 'select', label: 'Mode', default: 'a' },
      { key: 'pick', type: 'select', label: 'Pick', default: 'a', options: [{ value: 'a' }] },
      // a label that is not text
      { key: 'width', type: 'number', label: 7, default: 2 },
      // what the TV can show
      { key: 'factor', type: 'number', label: 'Factor', default: 3, min: 1, max: 9, step: 1 },
      { key: 'showLabels', type: 'boolean', label: 'Show labels', default: false },
      {
        key: 'labelColor',
        type: 'color',
        label: 'Label colour',
        default: '#2962ff',
        activeWhen: { key: 'showLabels', is: true },
      },
    ],
    plots: [{ key: 'v', type: 'line' }],
    calc: (bars: unknown[]) => ({ v: bars.map(() => null) }),
  } as never)
}

test('a study with an odd descriptor (no label, a choice without options) leaves those settings out: its pane is still ready, with the settings the TV can show (task 9b, C4)', async () => {
  registerOdd()
  const init = fixtureGridInit()
  const ws = clone(init.workspace) as Obj & { panes: Array<Obj & { chart: { indicators: Obj[] } }> }
  ws.panes[1]?.chart.indicators.push({
    instanceId: 'odd1',
    indicatorId: 'openscript:odd',
    paneIndex: 0,
    visible: true,
    settings: {},
  })
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, { ...init, workspace: ws } as unknown as JSONValue)
  await waitFor(page.ready)
  expect(page.loadErrors()).toEqual([])
  const odd = page.info().panes[1]?.studies.find((s) => s.indicatorId === 'openscript:odd')
  expect(odd?.inputs?.map((i) => i.key)).toEqual(['factor', 'showLabels', 'labelColor'])
  // later pane events say the same
  page.push(GRID_TOPICS.command, { op: 'interval', pane: 'p1', interval: '5m' })
  const last = paneEventsOf(page, 'p1').at(-1)
  expect(last?.studies.find((s) => s.instanceId === odd?.instanceId)?.inputs).toHaveLength(3)
})

test('a setting with activeWhen says it is off while its condition is false, and carries the condition native reads its draft with (task 9b, C7)', async () => {
  registerOdd()
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  page.push(GRID_TOPICS.command, { op: 'addStudy', pane: 'p1', indicatorId: 'openscript:odd' })
  const odd = page
    .cell('p1')
    .widget.chart.indicators()
    .find((i) => i.indicatorId === 'openscript:odd')
  if (odd === undefined) throw new Error('no odd study on p1')
  const inputsOf = () =>
    paneEventsOf(page, 'p1')
      .at(-1)
      ?.studies.find((s) => s.instanceId === odd.id)?.inputs
  expect(inputsOf()).toEqual([
    { key: 'factor', label: 'Factor', kind: 'number', value: 3, min: 1, max: 9, step: 1 },
    { key: 'showLabels', label: 'Show labels', kind: 'boolean', value: false },
    {
      key: 'labelColor',
      label: 'Label colour',
      kind: 'color',
      value: '#2962ff',
      active: false,
      when: { key: 'showLabels', is: true },
    },
  ])
  page.push(GRID_TOPICS.command, {
    op: 'studySettings',
    pane: 'p1',
    instanceId: odd.id,
    settings: { showLabels: true },
  })
  expect(inputsOf()?.find((i) => i.key === 'labelColor')).toEqual({
    key: 'labelColor',
    label: 'Label colour',
    kind: 'color',
    value: '#2962ff',
    when: { key: 'showLabels', is: true },
  })
  expect(page.errors()).toEqual([])
})

test('the pane menu commands with a field the page does not read are refused', () => {
  for (const bad of [
    { op: 'symbol', pane: 'p0' },
    { op: 'symbol', pane: 'p0', inst: { exchange: 'NSE' } },
    { op: 'symbol', pane: 'p0', inst: { exchange: 'NSE', symbol: '' } },
    { op: 'interval', pane: 'p0', interval: 15 },
    { op: 'interval', pane: 'p0' },
    { op: 'chartType', pane: 'p0', chartType: '' },
    { op: 'addStudy', pane: 'p0' },
    { op: 'removeStudy', pane: 'p0', instanceId: 7 },
    { op: 'studySettings', pane: 'p0', instanceId: 'i1' },
    { op: 'studySettings', pane: 'p0', instanceId: 'i1', settings: [] },
    { op: 'studySettings', pane: 'p0', instanceId: 'i1', settings: { length: { deep: 1 } } },
    { op: 'studySettings', pane: 'p0', instanceId: 'i1', settings: { length: Number.NaN } },
    { op: 'studySettings', pane: 'p0', settings: { length: 3 } },
    {
      op: 'studySettings',
      pane: 'p0',
      instanceId: 'i1',
      settings: Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`k${i}`, i])),
    },
  ]) {
    expect([bad, isGridCommand(bad)]).toEqual([bad, false])
  }
  for (const good of [
    { op: 'symbol', pane: 'p0', inst: { exchange: 'NSE', symbol: 'RELIANCE' } },
    { op: 'interval', pane: 'p0', interval: '15m' },
    { op: 'chartType', pane: 'p0', chartType: 'heikin-ashi' },
    { op: 'addStudy', pane: 'p0', indicatorId: 'rsi' },
    { op: 'removeStudy', pane: 'p0', instanceId: 'i1' },
    {
      op: 'studySettings',
      pane: 'p0',
      instanceId: 'i1',
      settings: { length: 21, show: true, color: '#2962ff' },
    },
  ]) {
    expect([good, isGridCommand(good)]).toEqual([good, true])
  }
})

test('after a change a snapshot follows in 2 s; one over the cap is not sent', async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  expect(snapshots(page)).toEqual([])
  // two changes in a row: one snapshot, 2 s after the last
  page.push(GRID_TOPICS.command, { op: 'chartType', pane: 'p1', chartType: 'area' })
  await settle(1_000)
  page.push(GRID_TOPICS.command, { op: 'addStudy', pane: 'p1', indicatorId: 'rsi' })
  await settle(1_500)
  expect(snapshots(page)).toEqual([])
  await waitFor(() => snapshots(page).length === 1, 2_000)
  const workspace = snapshots(page)[0] as { panes: Array<{ id: string; chartType: string }> }
  expect(workspace).toEqual(JSON.parse(JSON.stringify(page.grid().getWorkspace())))
  expect(workspace.panes.find((p) => p.id === 'p1')?.chartType).toBe('area')
  // a pan or a zoom is no change of the setup: no snapshot
  page.push(GRID_TOPICS.command, { op: 'zoom', pane: 'p1', dir: 1 })
  await settle(2_500)
  expect(snapshots(page)).toHaveLength(1)

  // a workspace too large to send is not sent
  jest
    .spyOn(page.grid(), 'getWorkspace')
    .mockReturnValue({ huge: 'x'.repeat(MAX_SNAPSHOT_CHARS) } as never)
  page.push(GRID_TOPICS.command, { op: 'chartType', pane: 'p1', chartType: 'line' })
  await settle(2_500)
  expect(snapshots(page)).toHaveLength(1)
  expect(page.errors()).toEqual([])
  // the debounce waits on the real clock: this test takes about 9 s
}, 20_000)

test('a TV layout and the panes it fills are followed by one snapshot, so the TV keeps them (task 10, ruling M2-R13)', async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '2x2' })
  await settle(500)
  page.push(GRID_TOPICS.command, {
    op: 'fill',
    cells: [
      { pane: 'p2', inst: { exchange: 'NSE_INDEX', symbol: 'BANKNIFTY' }, interval: '5m' },
      { pane: 'p3', inst: { exchange: 'BSE_INDEX', symbol: 'SENSEX' }, interval: '5m' },
    ],
  })
  await settle(1_500)
  expect(snapshots(page)).toEqual([])
  await waitFor(() => snapshots(page).length === 1, 2_000)
  const workspace = snapshots(page)[0] as {
    layout: { preset?: string }
    panes: Array<{ id: string; symbol: string }>
  }
  expect(workspace.layout.preset).toBe('2x2')
  expect(workspace.panes.map((p) => [p.id, p.symbol])).toEqual(
    expect.arrayContaining([
      ['p2', 'BANKNIFTY'],
      ['p3', 'SENSEX'],
    ]),
  )
  // a layout alone (no pane to fill) is a snapshot too
  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '1x1' })
  await waitFor(() => snapshots(page).length === 2, 3_000)
  expect((snapshots(page)[1] as { layout: { preset?: string } }).layout.preset).toBe('1x1')
  expect(page.errors()).toEqual([])
}, 20_000)

// ── a layout pick keeps the TV's chart choices (task 11b, owner's TV 2026-12-01) ──────────────

/** The `hidden` panes each snapshot carried, in order (none: []). */
const hiddenOf = (page: Awaited<ReturnType<typeof mountGrid>>) =>
  page
    .events()
    .flatMap((e) =>
      e.name === 'snapshot' ? [((e as { hidden?: Obj[] }).hidden ?? []) as Obj[]] : [],
    )
/** What each pane shows, in reading order: its symbol, interval, chart type and studies. */
const shows = (page: Awaited<ReturnType<typeof mountGrid>>) =>
  page
    .grid()
    .cells()
    .map((c) => [
      c.widget.symbol(),
      c.widget.interval(),
      c.widget.chartType(),
      c.widget.chart.indicators().map((i) => i.indicatorId),
    ])

test('2 x 2 -> 1 x 1 -> 2 x 2 shows the same four panes: the panes a smaller layout hides are kept, with their interval, chart type and studies, and come back before anything is filled', async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fourPaneInit() as unknown as JSONValue)
  await waitFor(page.ready)
  // p0 active, so 1 x 1 keeps it (a smaller layout keeps the active pane)
  page.push(GRID_TOPICS.command, { op: 'focus', pane: 'p0' })
  // a TV change on p2 first: it is what comes back, not the web's
  page.push(GRID_TOPICS.command, { op: 'chartType', pane: 'p2', chartType: 'line' })
  page.push(GRID_TOPICS.command, { op: 'addStudy', pane: 'p2', indicatorId: 'supertrend' })
  const four = shows(page)
  expect(four.map((s) => s[0])).toEqual(['NIFTY', 'INFY', 'BANKNIFTY', 'RELIANCE'])
  expect(four[2]).toEqual(['BANKNIFTY', '5m', 'line', ['supertrend']])

  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '1x1' })
  expect(shows(page)).toEqual([four[0]])
  // the three it hid are kept: the snapshot after the change carries them, in reading order
  await waitFor(() => hiddenOf(page).length > 0, 4_000)
  expect(
    hiddenOf(page)
      .at(-1)
      ?.map((p) => p.symbol),
  ).toEqual(['INFY', 'BANKNIFTY', 'RELIANCE'])

  const n = page.events().length
  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '2x2' })
  expect(shows(page)).toEqual(four)
  // the panes it made are said as they are now, and then the layout, which names none to fill
  const after = page.events().slice(n)
  expect(after.map((e) => e.name)).toEqual(['pane', 'pane', 'pane', 'layout'])
  expect(after.at(-1)).toMatchObject({ name: 'layout', fill: [] })
  // a pane brought back links with no other
  expect(
    page
      .grid()
      .cells()
      .slice(1)
      .map((c) => c.linkGroup),
  ).toEqual([null, null, null])
  await waitFor(() => hiddenOf(page).length > 1 && hiddenOf(page).at(-1)?.length === 0, 4_000)
  expect(page.errors()).toEqual([])
}, 20_000)

test('a larger layout with fewer panes kept than cells brings the kept ones back first, and names the rest to fill', async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fourPaneInit() as unknown as JSONValue)
  await waitFor(page.ready)
  page.push(GRID_TOPICS.command, { op: 'focus', pane: 'p0' })
  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '1x2' })
  expect(shows(page).map((s) => s[0])).toEqual(['NIFTY', 'INFY'])
  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '1x1' })
  // hidden now: INFY (the latest to go comes back first), then BANKNIFTY and RELIANCE
  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '1x2' })
  expect(shows(page).map((s) => s[0])).toEqual(['NIFTY', 'INFY'])
  const n = page.events().length
  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '2x2' })
  expect(shows(page).map((s) => s[0])).toEqual(['NIFTY', 'INFY', 'BANKNIFTY', 'RELIANCE'])
  expect(page.events().slice(n).at(-1)).toMatchObject({ name: 'layout', fill: [] })
  expect(page.errors()).toEqual([])
})

test('a layout larger than every pane the TV has names the panes it made beyond them to fill', async () => {
  const page = await mountGrid()
  page.push(
    GRID_TOPICS.init,
    fixtureGridInit({
      source: 'none',
      workspace: null,
      settings: {},
      drawings: {},
      setup: null,
    }) as unknown as JSONValue,
  )
  await waitFor(page.ready)
  const n = page.events().length
  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '2x2' })
  const ids = page
    .grid()
    .cells()
    .map((c) => c.id)
  expect(page.events().slice(n).at(-1)).toMatchObject({ name: 'layout', fill: ids.slice(1) })
})

test("the panes a desk kept off screen come with grid.init and come back on a larger layout; the TV's snapshot command sends the grid at once", async () => {
  const init = fourPaneInit()
  const ws = clone(init.workspace) as Obj & { panes: Obj[]; layout: Obj }
  const [p0, p1, p2] = ws.panes as [Obj, Obj, Obj]
  const one = {
    ...ws,
    panes: [p0],
    layout: {
      rows: 1,
      columns: 1,
      slots: [{ paneId: 'p0', row: 0, column: 0, rowSpan: 1, columnSpan: 1 }],
      preset: '1x1',
      rowWeights: [1],
      columnWeights: [1],
    },
    activePaneId: 'p0',
  }
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, {
    ...init,
    source: 'tv',
    workspace: one,
    hidden: [p2, p1],
  } as unknown as JSONValue)
  await waitFor(page.ready)
  expect(shows(page).map((s) => s[0])).toEqual(['NIFTY'])
  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: 'left-2' })
  expect(shows(page).map((s) => s[0])).toEqual(['NIFTY', 'BANKNIFTY', 'INFY'])
  // INFY comes back with its studies (the web's sma)
  expect(shows(page)[2]?.[3]).toEqual(['sma'])
  // the snapshot at once, not 2 s later
  const before = snapshots(page).length
  page.push(GRID_TOPICS.command, { op: 'snapshot' } as JSONValue)
  expect(snapshots(page)).toHaveLength(before + 1)
  expect(isGridCommand({ op: 'snapshot' })).toBe(true)
  expect(page.errors()).toEqual([])
})

// ── a pane kept off screen keeps an id of its own (task 11b fix round 1, finding 1) ──────────

/** The last snapshot's pane ids on screen and off it. */
function lastIds(page: Awaited<ReturnType<typeof mountGrid>>) {
  const at = page.events().findLast((e) => e.name === 'snapshot') as
    | { workspace: { panes: Obj[] }; hidden?: Obj[] }
    | undefined
  return {
    shown: (at?.workspace.panes ?? []).map((p) => String(p.id)),
    hidden: (at?.hidden ?? []).map((p) => [String(p.id), p.symbol, p.chartType]),
  }
}

test('focus p1, 1 x 1, then 2 side by side: the grid names its new cell p2 while BANKNIFTY (p2) is kept off screen; the kept pane takes an id no other pane has, and 2 x 2 shows all four', async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, fourPaneInit() as unknown as JSONValue)
  await waitFor(page.ready)
  // a TV change on p2: the pane that must not be lost
  page.push(GRID_TOPICS.command, { op: 'chartType', pane: 'p2', chartType: 'line' })
  page.push(GRID_TOPICS.command, { op: 'addStudy', pane: 'p2', indicatorId: 'supertrend' })
  const banknifty = shows(page)[2]
  expect(banknifty).toEqual(['BANKNIFTY', '5m', 'line', ['supertrend']])
  page.push(GRID_TOPICS.command, { op: 'focus', pane: 'p1' })
  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '1x1' })
  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '1x2' })
  // the new cell took the id p2 and shows NIFTY (p0's, the latest to go)
  expect(
    page
      .grid()
      .cells()
      .map((c) => [c.id, c.widget.symbol()]),
  ).toEqual([
    ['p1', 'INFY'],
    ['p2', 'NIFTY'],
  ])
  page.push(GRID_TOPICS.command, { op: 'snapshot' } as JSONValue)
  const { shown, hidden } = lastIds(page)
  expect(shown).toEqual(['p1', 'p2'])
  expect(hidden.map((h) => h.slice(1))).toEqual([
    ['BANKNIFTY', 'line'],
    ['RELIANCE', 'candlestick'],
  ])
  // no pane off screen has the id of one on screen, or of another off screen
  const all = [...shown, ...hidden.map((h) => h[0] as string)]
  expect(new Set(all).size).toBe(all.length)
  // and a larger layout shows all four, BANKNIFTY as the TV left it
  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '2x2' })
  expect(shows(page).map((s) => s[0])).toEqual(['INFY', 'NIFTY', 'BANKNIFTY', 'RELIANCE'])
  expect(shows(page)[2]).toEqual(banknifty)
  expect(page.errors()).toEqual([])
}, 20_000)

test('a desk kept before the fix, whose pane off screen has the id of one on screen, comes back with an id of its own', async () => {
  const init = fourPaneInit()
  const ws = clone(init.workspace) as Obj & { panes: Obj[]; layout: Obj }
  const [p0, p1, p2] = ws.panes as [Obj, Obj, Obj]
  const one = {
    ...ws,
    panes: [p0],
    layout: {
      rows: 1,
      columns: 1,
      slots: [{ paneId: 'p0', row: 0, column: 0, rowSpan: 1, columnSpan: 1 }],
      preset: '1x1',
      rowWeights: [1],
      columnWeights: [1],
    },
    activePaneId: 'p0',
  }
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, {
    ...init,
    source: 'tv',
    workspace: one,
    hidden: [{ ...p2, id: 'p0' }, p1, { ...p1, id: 'p1', symbol: 'TCS' }],
  } as unknown as JSONValue)
  await waitFor(page.ready)
  page.push(GRID_TOPICS.command, { op: 'snapshot' } as JSONValue)
  const { shown, hidden } = lastIds(page)
  expect(shown).toEqual(['p0'])
  expect(hidden.map((h) => h[1])).toEqual(['BANKNIFTY', 'INFY', 'TCS'])
  const all = [...shown, ...hidden.map((h) => h[0] as string)]
  expect(new Set(all).size).toBe(all.length)
  expect(page.errors()).toEqual([])
})

// ── each pane's read-outs at 2 x 2 (task 9c, from the owner's TV, 2 December 2026) ──────────────
// The owner's 2 x 2 MCX desk from OpenAlgo web at 960 x 540: each cell about 430 x 230 CSS px, its
// chart 206 px tall under the 24 px info line. GOLD's RSI 14 pane, a fifth of the price pane's
// height in the web's layout, was about 12 px of plot there, its legend over its band labels; and
// each info line ended "C 8", its close cut at the cell's edge.

/** Every element at the size of a 2 x 2 cell's chart at 960 x 540 (jsdom lays nothing out). */
function quadCells() {
  jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(430)
  jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(206)
}
/** A scale label's row: the axis's 11 px text with its padding. */
const LABEL_ROW = 18
/** Every element at the size of a 1 x 1 cell's chart at 960 x 540. */
function singleCell() {
  jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(960)
  jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(516)
}
/** A study pane's price scale as the web saves it. */
const STUDY_SCALE = {
  marginTop: 0.1,
  marginBottom: 0.1,
  minMove: 0,
  mode: 'linear',
  inverted: false,
  autoScale: true,
}
const paneState = (weight: number) => ({ weight, priceScale: STUDY_SCALE })
type Study = { instanceId: string; indicatorId: string; paneIndex: number }
const studyOf = (instanceId: string, indicatorId: string, paneIndex: number): Study => ({
  instanceId,
  indicatorId,
  paneIndex,
})
/** GOLD's: Supertrend 10 3 on the price pane and RSI 14 in a pane a fifth of its height. */
const GOLD_STUDIES = [studyOf('c1', 'supertrend', 0), studyOf('c2', 'rsi', 1)]

/** The owner's 2 x 2 MCX desk on the web, with GOLD's studies and pane weights as given. */
function ownerDesk(gold: Study[] = GOLD_STUDIES, weights = [1, 0.2]): GridInit {
  const init = fixtureGridInit()
  const ws = clone(init.workspace) as Obj & { panes: Array<Obj & { chart: Obj }> }
  const base = ws.panes[1] as Obj & { chart: Obj }
  const pane = (id: string, symbol: string, studies: Study[], panes?: number[]) => ({
    ...clone(base),
    id,
    symbol,
    exchange: 'MCX',
    interval: '15m',
    chartType: 'candlestick',
    settings: {},
    chart: {
      version: base.chart.version,
      indicators: studies.map((s) => ({ ...s, visible: true, settings: {} })),
      ...(panes ? { panes: panes.map(paneState) } : {}),
    },
  })
  ws.panes = [
    pane('p0', 'CRUDEOIL18DEC26FUT', [studyOf('a1', 'halftrend', 0)]),
    pane('p1', 'SILVER05MAR27FUT', [studyOf('b1', 'bollinger', 0)]),
    pane('p2', 'GOLD05FEB27FUT', gold, weights),
    pane('p3', 'NATURALGAS28DEC26FUT', [studyOf('d1', 'ema', 0), studyOf('d2', 'ema', 0)]),
  ]
  ws.layout = {
    rows: 2,
    columns: 2,
    slots: ['p0', 'p1', 'p2', 'p3'].map((paneId, i) => ({
      paneId,
      row: Math.floor(i / 2),
      column: i % 2,
      rowSpan: 1,
      columnSpan: 1,
    })),
    preset: '2x2',
    rowWeights: [1, 1],
    columnWeights: [1, 1],
  }
  ws.activePaneId = 'p0'
  return {
    ...init,
    settings: {},
    drawings: {},
    calendars: { NSE, MCX: NSE },
    workspace: ws as unknown as GridInit['workspace'],
  }
}
/**
 * A study pane's levels as the chart draws them (openalgo-charts 2.7.5 price-line.ts): each a line
 * with an 18 px tag on the price axis and, when titled, an 18 px label at the plot's left, both
 * centred on the line; y from the pane's own scale, top to bottom.
 */
function levelsDrawn(chart: Chart, paneIndex: number) {
  const pane = chart.panes()[paneIndex]
  if (pane === undefined) return []
  return pane
    .primitives()
    .flatMap((p) => (p instanceof PriceLine ? [p.options()] : []))
    .map((o) => ({
      price: o.price,
      titled: (o.leftLabel ?? '') !== '',
      y: pane.priceScale.priceToY(o.price),
    }))
    .sort((a, b) => a.y - b.y)
}
/**
 * Where a study pane's read-outs meet, measured from the chart: its legend's row (the library's
 * 6 px inset and its row at the chart's icon size, drawn over everything at the plot's top left)
 * over a titled level's label (at the plot's left too), and two levels' axis tags over each other.
 */
function readoutClashes(chart: Chart, paneIndex: number): string[] {
  const legendFoot = LEGEND_TOP + legendRow(chart.legendIconSize())
  const levels = levelsDrawn(chart, paneIndex)
  const half = LABEL_ROW / 2
  return [
    ...levels
      .filter((l) => l.titled && l.y - half < legendFoot)
      .map(
        (l) => `the legend (to ${legendFoot} px) over the ${l.price} label (from ${l.y - half} px)`,
      ),
    ...levels.slice(1).flatMap((l, k) => {
      const above = levels[k]
      return above !== undefined && l.y - above.y < LABEL_ROW
        ? [`the ${above.price} and ${l.price} tags ${l.y - above.y} px apart`]
        : []
    }),
  ]
}
/** The last snapshot's chart panes (weight and fold) for one pane id. */
function snapshotPanes(page: Page, id: string) {
  page.push(GRID_TOPICS.command, { op: 'snapshot' } as JSONValue)
  const at = snapshots(page).at(-1) as { panes: Array<Obj & { chart: Obj }> } | undefined
  const pane = at?.panes.find((p) => p.id === id)
  return (pane?.chart.panes ?? []) as Array<{ weight: number; collapsed?: boolean }>
}

test("the owner's GOLD RSI 14 in a 2 x 2 cell: no open RSI pane there clears its legend and its level labels beside a half-height price pane, so it folds to its one-line strip and the price pane keeps the rest; the snapshot keeps the web's weights (task 9c)", async () => {
  quadCells()
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, ownerDesk() as unknown as JSONValue)
  await waitFor(page.ready)
  await settle()
  const gold = page.cell('p2').widget
  const chart = gold.chart
  expect(chart.indicators().map((i) => [i.indicatorId, i.paneIndex])).toEqual([
    ['supertrend', 0],
    ['rsi', 1],
  ])
  // RSI's levels, as the chart draws them: OB at 70, an untitled 50, OS at 30
  expect(levelsDrawn(chart, 1).map((l) => [l.price, l.titled])).toEqual([
    [70, true],
    [50, false],
    [30, true],
  ])
  // its OB label (18 px on the 70 line, 0.3 of the plot down its declared 0..100) clears the
  // legend's 24 px row only at 110 px of plot; beside a price pane of half the 206 px chart, the
  // RSI pane can have at most 206 - 103 - 22 = 81: so it is its one-line strip (its legend's row,
  // the study's name and value), and the price pane has the rest of the chart
  expect(chart.paneCollapsed(1)).toBe(true)
  const strip = legendRow(chart.legendIconSize()) + 12 + 22
  expect(chart.plotRect(0)?.height ?? 0).toBeGreaterThanOrEqual(206 - strip - 1)
  expect(chart.plotRect(0)?.height ?? 0).toBeGreaterThanOrEqual(206 / 2)
  // the page's own act: no undo step, and the TV's desk keeps the web's proportions
  expect(gold.history.canUndo()).toBe(false)
  expect(snapshotPanes(page, 'p2')).toEqual([
    expect.objectContaining({ weight: 1 }),
    expect.not.objectContaining({ collapsed: true }),
  ])
  expect(snapshotPanes(page, 'p2').map((p) => p.weight)).toEqual([1, 0.2])
  expect(page.errors()).toEqual([])
}, 20_000)

test("the owner's GOLD in a 1 x 1 cell (the web's weights 1 and 0.2): its RSI pane opens with the legend clear of the OB label and the 70, 50 and 30 tags apart, measured from the chart (task 9c)", async () => {
  singleCell()
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, ownerDesk() as unknown as JSONValue)
  await waitFor(page.ready)
  await settle()
  const chart = page.cell('p2').widget.chart
  expect(chart.paneCollapsed(1)).toBe(false)
  expect(levelsDrawn(chart, 1)).toHaveLength(3)
  expect(readoutClashes(chart, 1)).toEqual([])
  expect(chart.plotRect(1)?.height ?? 0).toBeGreaterThanOrEqual(110)
  expect(chart.plotRect(0)?.height ?? 0).toBeGreaterThanOrEqual(516 / 2)
  expect(snapshotPanes(page, 'p2').map((p) => p.weight)).toEqual([1, 0.2])
  expect(page.errors()).toEqual([])
}, 20_000)

test("a 1 x 1 cell keeps the web's pane proportions when they already give the study its minimum (task 9c)", async () => {
  singleCell()
  const weights = jest.spyOn(Chart.prototype, 'setPaneWeight')
  const page = await mountGrid()
  // RSI at 0.4 of the price pane: 147 px of the 516 px chart, a 125 px plot, over its 110
  page.push(GRID_TOPICS.init, ownerDesk(GOLD_STUDIES, [1, 0.4]) as unknown as JSONValue)
  await waitFor(page.ready)
  await settle()
  const chart = page.cell('p2').widget.chart
  expect([chart.paneWeight(0), chart.paneWeight(1)]).toEqual([1, 0.4])
  expect(readoutClashes(chart, 1)).toEqual([])
  expect(weights).not.toHaveBeenCalled()
}, 20_000)

test('two study panes in a 2 x 2 cell fold to their one-line strips and the price pane keeps half; the cell grown to 1 x 1 opens them, each at least the minimum; the snapshot keeps the web folds (task 9c)', async () => {
  quadCells()
  const page = await mountGrid()
  const gold = [...GOLD_STUDIES, studyOf('c3', 'macd', 2)]
  page.push(GRID_TOPICS.init, ownerDesk(gold, [1, 0.2, 0.2]) as unknown as JSONValue)
  await waitFor(page.ready)
  await settle()
  const chart = page.cell('p2').widget.chart
  expect([chart.paneCollapsed(1), chart.paneCollapsed(2)]).toEqual([true, true])
  expect(chart.plotRect(0)?.height ?? 0).toBeGreaterThanOrEqual(206 / 2)
  expect(snapshotPanes(page, 'p2')).toEqual([
    expect.objectContaining({ weight: 1 }),
    expect.not.objectContaining({ collapsed: true }),
    expect.not.objectContaining({ collapsed: true }),
  ])
  // the cell grows to a 1 x 1 (the chart's resize observer tells it its new size)
  jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(516)
  act(() => chart.applySize(960, 516))
  expect([chart.paneCollapsed(1), chart.paneCollapsed(2)]).toEqual([false, false])
  expect(readoutClashes(chart, 1)).toEqual([])
  expect(chart.plotRect(2)?.height ?? 0).toBeGreaterThanOrEqual(STUDY_PANE_MIN)
  expect(chart.plotRect(0)?.height ?? 0).toBeGreaterThanOrEqual(516 / 2)
  expect(page.errors()).toEqual([])
}, 20_000)

test('three study panes in a 2 x 2 cell: the cell shows the price pane alone, and the studies come back when it grows (task 9c)', async () => {
  quadCells()
  const page = await mountGrid()
  const gold = [...GOLD_STUDIES, studyOf('c3', 'macd', 2), studyOf('c4', 'atr', 3)]
  page.push(GRID_TOPICS.init, ownerDesk(gold, [1, 0.2, 0.2, 0.2]) as unknown as JSONValue)
  await waitFor(page.ready)
  await settle()
  const chart = page.cell('p2').widget.chart
  expect(chart.maximizedPane()).toBe(0)
  expect(chart.plotRect(1)).toBeNull()
  jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(516)
  act(() => chart.applySize(960, 516))
  expect(chart.maximizedPane()).toBeNull()
  // in 516 px RSI's 110, MACD's 64 and ATR's 64 with its time axis do not all fit beside a price
  // pane of half: the farthest, ATR, is its strip; RSI and MACD open, RSI clear of its legend
  expect([1, 2, 3].map((i) => chart.paneCollapsed(i))).toEqual([false, false, true])
  expect(readoutClashes(chart, 1)).toEqual([])
  expect(chart.plotRect(2)?.height ?? 0).toBeGreaterThanOrEqual(STUDY_PANE_MIN)
  expect(chart.plotRect(0)?.height ?? 0).toBeGreaterThanOrEqual(516 / 2)
  expect(snapshotPanes(page, 'p2').map((p) => p.weight)).toEqual([1, 0.2, 0.2, 0.2])
  expect(page.errors()).toEqual([])
}, 20_000)

test('a study added from the pane menu in a 2 x 2 cell: a MACD pane opens at the minimum, an RSI pane is its one-line strip (task 9c)', async () => {
  quadCells()
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, ownerDesk() as unknown as JSONValue)
  await waitFor(page.ready)
  page.push(GRID_TOPICS.command, { op: 'addStudy', pane: 'p0', indicatorId: 'macd' })
  page.push(GRID_TOPICS.command, { op: 'addStudy', pane: 'p1', indicatorId: 'rsi' })
  await settle()
  const macd = page.cell('p0').widget.chart
  expect(macd.panes()).toHaveLength(2)
  expect(macd.paneCollapsed(1)).toBe(false)
  expect(macd.plotRect(1)?.height ?? 0).toBeGreaterThanOrEqual(STUDY_PANE_MIN)
  expect(macd.plotRect(0)?.height ?? 0).toBeGreaterThanOrEqual(206 / 2)
  const rsi = page.cell('p1').widget.chart
  expect(rsi.panes()).toHaveLength(2)
  expect(rsi.paneCollapsed(1)).toBe(true)
  expect(rsi.plotRect(0)?.height ?? 0).toBeGreaterThanOrEqual(206 / 2)
}, 20_000)

/** Prices as wide as SILVER's: three closed 5-minute candles near 1,55,899. */
function silverBars(): JSONValue {
  const last = Math.floor(Date.now() / 300_000) * 300 - 300
  return [2, 1, 0].map((k) => ({
    timestamp: last - 300 * k,
    open: 155_801 + k,
    high: 155_899 + k,
    low: 155_101 + k,
    close: 155_855 + k,
    volume: 12_345,
  }))
}
/** What a status line's item measures in Roboto at its 11.5 px, a tenth wider for its weights. */
function measureLineItems() {
  const real = HTMLElement.prototype.getBoundingClientRect
  jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const parent = this.parentElement?.classList
    const item = parent?.contains('oac-statusline') || parent?.contains('oac-statusline__title')
    if (!item) return real.call(this)
    const text = this.textContent ?? ''
    const width = text === '' ? 0 : textWidthAtMost(text, 11.5) * 1.1 + 4
    return { x: 0, y: 0, left: 0, top: 0, right: width, bottom: 24, width, height: 24 } as DOMRect
  })
}

test("each pane's info line at 2 x 2 gives way from its least useful end: O, H and L go before the close, which is never cut (task 9c)", async () => {
  quadCells()
  measureLineItems()
  const page = await mountGrid({
    answer: (m) => (isHistory(m) ? ok(silverBars()) : undefined),
  })
  page.push(GRID_TOPICS.init, ownerDesk() as unknown as JSONValue)
  await waitFor(page.ready)
  await settle(100)
  for (const cell of page.grid().cells()) {
    const line = cell.widget.root.querySelector<HTMLElement>(':scope > .oac-statusline')
    const drops = (line?.dataset.oaDrop ?? '').split(' ')
    expect([cell.id, drops]).toEqual([cell.id, expect.arrayContaining(['o', 'hl'])])
    expect(drops).not.toContain('chg')
    // the close is on the line, and the title can draw its symbol without the exchange
    expect(line?.querySelector('.oac-statusline__c b')?.textContent).toBe('1,55,855.00')
    const title = line?.querySelector<HTMLElement>('.oac-statusline__title')
    expect(title?.dataset.oaSym).toBe(cell.widget.symbol())
  }
  // the page's rule hides a dropped item whole
  const css = [...document.querySelectorAll('style')].map((s) => s.textContent).join('\n')
  expect(css).toContain('.oac-statusline[data-oa-drop~="o"] > .oac-statusline__o')
  expect(page.errors()).toEqual([])
}, 20_000)

// ── new panes draw the grid lines the chart tools show (0.1.1, the owner's TV, 3 December 2026) ──
// On 0.1.0, after a fresh sign-in with no TV choice, the web's one pane had no grid lines and the
// chart tools said "Grid lines: Off"; Layout 2 x 2 then made three panes that drew them. Without a
// TV choice the page applied nothing to the cells a layout made, so each took the library's
// default (lines on), while ready had said none showed. Now every pane the page makes takes the
// lines ready said: the TV's choice, else the web's as the page found them.

/** The owner's web desk on 3 December: one pane (p0), its grid lines off on both axes. */
function webWithoutLines(over: Partial<GridInit> = {}): GridInit {
  const init = fixtureGridInit()
  const ws = clone(init.workspace) as Obj & { panes: Array<Obj & { chart: Obj }> }
  const p0 = ws.panes[0] as Obj & { chart: Obj }
  const off = { 'canvas.grid.vertLines': false, 'canvas.grid.horzLines': false }
  const one = {
    ...ws,
    panes: [
      {
        ...p0,
        chart: { ...p0.chart, grid: { vertLines: false, horzLines: false } },
        settings: off,
      },
    ],
    layout: {
      rows: 1,
      columns: 1,
      slots: [{ paneId: 'p0', row: 0, column: 0, rowSpan: 1, columnSpan: 1 }],
      preset: '1x1',
      rowWeights: [1],
      columnWeights: [1],
    },
    activePaneId: 'p0',
  }
  return {
    ...init,
    workspace: one as unknown as GridInit['workspace'],
    settings: { p0: off },
    ...over,
  }
}
/** Each pane on screen, in reading order, and whether it draws any grid line. */
const anyLines = (page: Page) =>
  linesOf(page).map(({ id, vertLines, horzLines }) => [id, vertLines || horzLines])

test("without a TV choice the panes a layout makes draw the web's grid lines, as ready said them: none, through a fill, a symbol, an interval and a study (0.1.1)", async () => {
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, webWithoutLines() as unknown as JSONValue)
  await waitFor(page.ready)
  // what the chart tools' Grid lines says
  expect(page.info().gridLines).toBe(false)
  expect(anyLines(page)).toEqual([['p0', false]])

  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '2x2' })
  const ids = page
    .grid()
    .cells()
    .map((c) => c.id)
  expect(ids).toHaveLength(4)
  expect(anyLines(page)).toEqual(ids.map((id) => [id, false]))
  // native fills the panes it made, then the owner changes them with the remote
  page.push(GRID_TOPICS.command, {
    op: 'fill',
    cells: [
      { pane: ids[1], inst: { exchange: 'NSE_INDEX', symbol: 'NIFTY' }, interval: '5m' },
      { pane: ids[2], inst: { exchange: 'NSE_INDEX', symbol: 'BANKNIFTY' }, interval: '5m' },
      { pane: ids[3], inst: { exchange: 'NSE', symbol: 'RELIANCE' }, interval: '5m' },
    ],
  } as unknown as JSONValue)
  page.push(GRID_TOPICS.command, {
    op: 'symbol',
    pane: ids[1],
    inst: { exchange: 'NSE', symbol: 'INFY' },
  } as unknown as JSONValue)
  page.push(GRID_TOPICS.command, { op: 'interval', pane: ids[2], interval: '15m' })
  page.push(GRID_TOPICS.command, { op: 'addStudy', pane: ids[3], indicatorId: 'supertrend' })
  await settle(100)
  expect(anyLines(page)).toEqual(ids.map((id) => [id, false]))
  expect(page.errors()).toEqual([])
}, 20_000)

test("without a TV choice the web's lines shown are what new panes draw: two web panes with lines, made 2 x 2 (0.1.1)", async () => {
  const page = await mountGrid()
  // the shared example: p0 with its horizontal lines only, p1 with both
  page.push(GRID_TOPICS.init, fixtureGridInit() as unknown as JSONValue)
  await waitFor(page.ready)
  expect(page.info().gridLines).toBe(true)
  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '2x2' })
  const made = linesOf(page).slice(2)
  expect(made).toHaveLength(2)
  for (const pane of made) expect(pane).toMatchObject({ vertLines: true, horzLines: true })
  // the web's own panes keep the web's lines
  expect(linesOf(page).slice(0, 2)).toEqual([
    { id: 'p0', vertLines: false, horzLines: true },
    { id: 'p1', vertLines: true, horzLines: true },
  ])
  expect(page.errors()).toEqual([])
})

test('without a TV choice a pane the desk kept off screen comes back with the lines ready said, and the page built again from the snapshot draws none (0.1.1)', async () => {
  // INFY, kept off screen by an earlier layout: its own chart state has the library's lines
  const ws = fourPaneInit().workspace as unknown as { panes: Array<{ [k: string]: JSONValue }> }
  const kept = ws.panes[1] as { [k: string]: JSONValue }
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, webWithoutLines({ source: 'tv', hidden: [kept] }) as never)
  await waitFor(page.ready)
  expect(page.info().gridLines).toBe(false)
  page.push(GRID_TOPICS.command, { op: 'setLayout', preset: '1x2' })
  expect(shows(page).map((s) => s[0])).toEqual(['NIFTY', 'INFY'])
  expect(anyLines(page).map(([, any]) => any)).toEqual([false, false])

  // the TV keeps the snapshot as its desk, and the next app open builds the page from it
  await waitFor(() => snapshots(page).length > 0, 4_000)
  const desk = snapshots(page).at(-1) as GridInit['workspace']
  const again = await mountGrid()
  again.push(GRID_TOPICS.init, webWithoutLines({ source: 'tv', workspace: desk }) as never)
  await waitFor(again.ready)
  expect(again.info().gridLines).toBe(false)
  expect(anyLines(again).map(([, any]) => any)).toEqual([false, false])
  expect(page.errors()).toEqual([])
  expect(again.errors()).toEqual([])
}, 20_000)

test("without a TV choice a desk whose panes disagree opens with every pane drawing the lines ready says: one saved on 0.1.0, the web's pane without lines beside the panes Layout made with the library's (0.1.1)", async () => {
  // a TV with no Grid lines choice that used Layout on 0.1.0 kept this desk: p0 the web's, with
  // no lines, and p1 to p3 with the library's own lines, on
  const four = fourPaneInit()
  const ws = clone(four.workspace) as Obj & { panes: Array<Obj & { chart: Obj }> }
  const p0 = ws.panes[0] as Obj & { chart: Obj }
  ws.panes[0] = { ...p0, chart: { ...p0.chart, grid: { vertLines: false, horzLines: false } } }
  const off = { 'canvas.grid.vertLines': false, 'canvas.grid.horzLines': false }
  const page = await mountGrid()
  page.push(GRID_TOPICS.init, {
    ...four,
    source: 'tv',
    workspace: ws,
    // and p1 with its horizontal lines only
    settings: { p0: off, p1: { 'canvas.grid.vertLines': false } },
  } as unknown as JSONValue)
  await waitFor(page.ready)
  // what the chart tools' Grid lines says, and what every pane draws
  expect(page.info().gridLines).toBe(true)
  expect(anyLines(page)).toEqual(['p0', 'p1', 'p2', 'p3'].map((id) => [id, true]))
  // a pane that shows some of them keeps its own
  expect(linesOf(page)[1]).toEqual({ id: 'p1', vertLines: false, horzLines: true })
  // Grid lines pressed: every pane, both ways
  page.push(GRID_TOPICS.command, { op: 'gridLines', on: false })
  expect(anyLines(page)).toEqual(['p0', 'p1', 'p2', 'p3'].map((id) => [id, false]))
  expect(page.errors()).toEqual([])
}, 20_000)
