// The chart, the signed-in TV's landing screen (TV design 5.3, 6): the grid page in one WebView,
// fed over the bridge by the real services container over a fake OpenAlgo, with chart sync played
// by the test. The page itself is played by the test too (the DOM host is mocked, as on the phone):
// it loads, gets its grid.init, says ready, asks for history and search, and opens its socket.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native'
import { AppState, type AppStateStatus, BackHandler } from 'react-native'
import {
  ChartSyncContext,
  LONG_BACKGROUND_MS,
  OPEN_WAIT_MS,
  TV_MAX_PANES,
} from '~/core/chartsync/contract'
import { projectGrid } from '~/core/chartsync/projectGrid'
import { ChartSetupSchema } from '~/core/chartsync/schemas'
import { useConnection } from '~/core/services/connection'
import {
  createServices,
  disposeServices,
  type Services,
  ServicesProvider,
} from '~/core/services/services'
import type { DomHostProps } from '~/dom/bridge/DomHost'
import {
  type CellRect,
  DOM_WS_URL,
  type DomEvent,
  type DomReply,
  type DomSocketMsg,
  GRID_TOPICS,
  type GridDomProps,
  type GridInit,
  type GridReady,
  type JSONValue,
  type NativeToDom,
} from '~/dom/bridge/protocol'
import { DEFAULT_CALENDARS, DEFAULT_TIMINGS, IST_OFFSET_MS } from '~/market/chart/calendar'
import { FALLBACK_INTERVALS } from '~/market/chart/intervals'
import { tokens } from '~/ui/tokens'
import fixture from '../../../test/fixtures/chartSync/state-reply.json'
import grid8 from '../../../test/fixtures/chartSync/state-reply-grid8.json'
import { expectLog, keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import {
  type FakeChartSync,
  fakeChartSync,
  fakePrepared,
  fakeSetup,
} from '../../../test/helpers/fakeChartSync'
import type { Route, ScriptedReply } from '../../../test/helpers/fakeFetch'
import { AUTH_OK } from '../../../test/helpers/fakeSocket'
import { DEVICE_NAME, ORIGIN, seedSignedIn } from '../../../test/helpers/signedIn'
import { ChartScreen } from './ChartScreen'
import { GONE_COPY, TIMEOUT_COPY } from './copy'
import { useGridStore } from './gridStore'
import { PANE_NOTICE_HEIGHT } from './PaneNotice'
import { GRID_READY_TIMEOUT_MS, LONG_RETURN_WAIT_MS, SOURCE_WAIT_MS } from './useGridPage'

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() }
/** Whether the chart is the screen in front; Settings over it takes the focus. */
const mockFocus = { on: true, subs: new Set<() => void>() }
jest.mock('expo-router', () => {
  const { useSyncExternalStore } = require('react')
  return {
    useRouter: () => mockRouter,
    useIsFocused: (): boolean =>
      useSyncExternalStore(
        (fn: () => void) => {
          mockFocus.subs.add(fn)
          return () => {
            mockFocus.subs.delete(fn)
          }
        },
        () => mockFocus.on,
      ),
  }
})
// Focused and in the foreground: the test's focus (jest's AppState is never 'active').
jest.mock('~/core/realtime/useScreenActive', () => ({
  useScreenActive: () => require('expo-router').useIsFocused(),
}))

/**
 * A DOM host that records what the screen gives it, as the real one would see it: each mount (a
 * new `key`) is a new page with its own number. The page itself is played by the test.
 */
type Host = DomHostProps<GridDomProps> & { n: number }
const mockDom: { mounts: number; host: Host | null } = { mounts: 0, host: null }
jest.mock('~/dom/bridge/DomHost', () => {
  const { createElement, useEffect, useState } = require('react')
  const { View } = require('react-native')
  return {
    ...jest.requireActual('~/dom/bridge/DomHost'),
    DomHost: (p: DomHostProps<GridDomProps>) => {
      const [n] = useState(() => ++mockDom.mounts)
      mockDom.host = { ...p, n }
      useEffect(
        () => () => {
          // the real host stops delivering when it goes
          p.outbox.detach()
          if (mockDom.host?.n === n) mockDom.host = null
        },
        [n],
      )
      return createElement(View, { testID: p.testID })
    },
  }
})
// The page's own code runs in the dom project; here it is never loaded.
jest.mock('./entry', () => ({ GridDom: () => null }))

// Tuesday 2026-12-01, 09:30 IST: NSE is open.
const T0 = Date.UTC(2026, 11, 1, 4, 0)
const WS_URL = 'ws://192.168.1.6:8765'
const GRID = projectGrid(ChartSetupSchema.parse(fixture.data), TV_MAX_PANES)
const NIFTY = { exchange: 'NSE_INDEX', symbol: 'NIFTY' }

const ok = (body: unknown): ScriptedReply => ({ status: 200, body })
const success = (data: unknown) => ok({ status: 'success', data })
const midnight = (d: string) => Date.parse(`${d}T00:00:00Z`) - IST_OFFSET_MS
/** The server's own hours for a day (an IST server), every exchange at its defaults. */
const timings = (d: string) =>
  DEFAULT_TIMINGS.map((r) => ({
    exchange: r.exchange,
    start_time: midnight(d) + r.start_offset,
    end_time: midnight(d) + r.end_offset,
  }))
/** This year's one holiday: what tells the server's calendar from the defaults. */
const CHRISTMAS = {
  date: '2026-12-25',
  holiday_type: 'TRADING_HOLIDAY',
  closed_exchanges: ['NSE', 'BSE', 'NFO'],
  open_exchanges: [],
}
const INTERVALS = { seconds: ['5s'], minutes: ['1m', '3m', '60m'], hours: ['1h'], days: ['D'] }
const CANDLE = { timestamp: 1764560700, open: 24000, high: 24010, low: 23990, close: 24005 }
const FOUND = [{ symbol: 'NIFTY', exchange: 'NSE_INDEX', name: 'NIFTY 50' }]

const BASE_ROUTES: Record<string, Route> = {
  'POST /api/v1/intervals': success(INTERVALS),
  'POST /api/v1/market/holidays': (req) =>
    success((req.body as { year: number }).year === 2026 ? [CHRISTMAS] : []),
  'POST /api/v1/market/timings': (req) =>
    success(timings(String((req.body as { date: string }).date))),
  'POST /api/v1/history': success([CANDLE]),
  'POST /api/v1/search': success(FOUND),
}

const PANE = {
  id: 'p0',
  symbol: 'NIFTY',
  exchange: 'NSE_INDEX',
  interval: '5m',
  chartType: 'candlestick',
  studies: [],
  status: 'ready' as const,
}
const READY: GridReady = {
  panes: [PANE],
  active: 'p0',
  csp: true,
  indicators: 113,
  dropped: [],
  catalog: {
    chartTypes: [
      { id: 'candlestick', name: 'Candles' },
      { id: 'line', name: 'Line' },
    ],
    studies: [],
  },
}

type Seed = Awaited<ReturnType<typeof seedSignedIn>>
let services: Services | null = null
let seed: Seed | null = null
let chartSync: FakeChartSync | null = null
let view: { unmount: () => unknown } | null = null
/** What the page on screen was sent since it last loaded, in order. */
let delivered: NativeToDom[] = []
/** What every page was sent, over the whole test. */
let everything: NativeToDom[] = []

const pass = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms)
  })
/** A reply or a timer lands, and what it makes the screen push reaches the page. */
async function settle() {
  await pass(20)
  await pass(20)
}
/**
 * A page request goes out and its reply lands: the API's read bucket (5 a second, shared with
 * history) may be spent on the chart's own sources first.
 */
const answered = () => pass(1_000)

/** The real services container over a fake OpenAlgo, cold-started (unlocked, broker checked). */
async function setup(routes: Record<string, Route> = {}, o: { wsUrl?: string } = {}) {
  const s = await seedSignedIn({ routes: { ...BASE_ROUTES, ...routes }, wsUrl: o.wsUrl })
  seed = s
  const svc = createServices(s.profile, { ...s.platform, onSignedOut: () => {} })
  services = svc
  const started = svc.lifecycle.coldStart()
  await pass(10)
  await started
  return { s, svc }
}

const tree = () => {
  if (!services) throw new Error('setup first')
  return (
    <ServicesProvider value={services}>
      <ChartSyncContext.Provider value={chartSync}>
        <ChartScreen />
      </ChartSyncContext.Provider>
    </ServicesProvider>
  )
}

async function open() {
  view = await render(tree())
  await pass(10)
}

const host = (): Host => {
  const h = mockDom.host
  if (!h) throw new Error('no DOM host is mounted')
  return h
}

/** The page loads: its host takes the outbox (DomHost does on 'loaded'), then says so. */
async function load() {
  const h = host()
  delivered = []
  h.outbox.attach((batch) => {
    delivered.push(...batch)
    everything.push(...batch)
    return true
  })
  await event({ name: 'loaded' })
}

type EventBody = DomEvent extends infer E
  ? E extends unknown
    ? Omit<E, 'v' | 'kind'>
    : never
  : never
async function event(e: EventBody) {
  await act(async () => host().handlers.event?.({ v: 1, kind: 'event', ...e } as DomEvent))
  await pass(20)
}
/** The grid has painted every pane's first load; the screen logs the open time. */
async function ready(info: GridReady = READY) {
  const opened = expectLog('info', /\[chart\] open \d+ ms, panes \d+, csp (on|off)$/)
  await event({ name: 'ready', info })
  return opened
}

type SocketBody = DomSocketMsg extends infer M
  ? M extends unknown
    ? Omit<M, 'v' | 'kind' | 'sid'>
    : never
  : never
async function sock(sid: number, m: SocketBody) {
  await act(async () =>
    host().handlers.socket?.({ v: 1, kind: 'socket', sid, ...m } as DomSocketMsg),
  )
  await pass(20)
}
const send = (sid: number, frame: object) => sock(sid, { op: 'send', data: JSON.stringify(frame) })

/** A page request, answered once the test lets time pass. */
function request(rid: number, path: string, body: JSONValue) {
  const out: { reply: DomReply | null } = { reply: null }
  const ctl = new AbortController()
  void host()
    .handlers.request?.({ v: 1, kind: 'request', rid, method: 'POST', path, body }, ctl.signal)
    .then((r) => {
      out.reply = r
    })
  return out
}

const pushes = (topic: string, from: NativeToDom[] = delivered) =>
  from.flatMap((m) => (m.kind === 'push' && m.topic === topic ? [m.payload] : []))
/** The market_data frames a page socket was sent. */
const marketData = (sid: number) =>
  delivered.flatMap((m) => {
    if (m.kind !== 'socket' || m.sid !== sid || m.event !== 'message') return []
    const f = JSON.parse(m.data) as { type?: string; data?: unknown }
    return f.type === 'market_data' ? [f.data] : []
  })
const textOf = (n: unknown): string =>
  typeof n === 'string' ? n : ((n as { children?: unknown[] }).children ?? []).map(textOf).join('')
const text = (id: string) => textOf(screen.getByTestId(id))
const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id))
  await pass(20)
}
async function setFocus(on: boolean) {
  await act(async () => {
    mockFocus.on = on
    for (const fn of Array.from(mockFocus.subs)) fn()
  })
  await pass(20)
}
/** A route the test answers when it says. */
function gate() {
  let release: (r: ScriptedReply) => void = () => {}
  const promise = new Promise<ScriptedReply>((resolve) => {
    release = resolve
  })
  return { route: () => promise, release }
}

/** The log lines every test here makes over the real services: requests and the feed's. */
const HARNESS_LOGS = {
  info: / INFO \[(http\] [\w/]+ (\d{3}|failed|timeout) \d+ms|ws\] state \w+)$/,
  debug: / DEBUG \[ws\] /,
}

beforeEach(() => {
  jest.useFakeTimers({ now: T0 })
  useConnection.getState().reset()
  mockFocus.on = true
  mockDom.mounts = 0
  mockDom.host = null
  chartSync = null
  delivered = []
  everything = []
  keepExpectedLogs(HARNESS_LOGS)
})
afterEach(async () => {
  // Device sign-in: every request the server got carried the device token, never a key.
  for (const c of seed?.fake.fetch.calls ?? []) {
    expect(c.url).not.toMatch(/api_?key/i)
    expect(JSON.stringify(c.body ?? null)).not.toMatch(/api_?key|__native__/i)
    if (c.url.includes('/api/v1/')) expect(c.headers.authorization).toMatch(/^Bearer /)
  }
  await cleanup()
  if (services) disposeServices(services)
  services = null
  seed = null
  view = null
  jest.clearAllMocks()
  jest.restoreAllMocks()
  jest.useRealTimers()
})

describe('grid.init', () => {
  test("a loaded page gets grid.init with the server's intervals, the calendars and the projected workspace (source web); the sources still out at 3 s go as their fallbacks", async () => {
    chartSync = fakeChartSync({ epoch: 1 })
    chartSync.answer = fakePrepared(GRID, 1)
    await setup()
    await open()
    expect(host().props).toEqual({ scheme: 'dark' })
    expect(host().testID).toBe('chart-dom')
    // nothing goes before the page has loaded
    await pass(SOURCE_WAIT_MS)
    await load()
    const inits = pushes(GRID_TOPICS.init) as GridInit[]
    expect(inits).toEqual([
      {
        // the server's codes that history takes (60m is refused there), without seconds: the TV
        // polls (no live feed address)
        intervals: ['1m', '3m', '1h', 'D'],
        calendars: expect.objectContaining({
          NSE: {
            timezone: 'Asia/Kolkata',
            sessions: ['0915-1530:23456'],
            exceptions: { '2026-12-25': [] },
            preMarketMinutes: 15,
          },
        }),
        polling: true,
        source: 'web',
        workspace: GRID.workspace,
        settings: GRID.settings,
        drawings: GRID.drawings,
        fallback: NIFTY,
        setup: fakeSetup({ epoch: 1 }),
      },
    ])
    expect(GRID.workspace).not.toBeNull()
    // the calendars it carried are not sent again
    await settle()
    expect(pushes(GRID_TOPICS.calendars)).toEqual([])
    expect(chartSync.prepared).toBe(1)

    // Another TV, whose server and chart sync are slow: what is still out 3 s after the load goes
    // as its fallback, and the calendars follow when they come.
    await view?.unmount()
    if (services) disposeServices(services)
    mockDom.host = null
    const intervals = gate()
    const holidays = gate()
    chartSync = fakeChartSync({ epoch: 1 })
    chartSync.answer = 'gate'
    await setup({
      'POST /api/v1/intervals': intervals.route,
      'POST /api/v1/market/holidays': holidays.route,
    })
    await open()
    await load()
    await pass(SOURCE_WAIT_MS - 100)
    expect(pushes(GRID_TOPICS.init)).toEqual([])
    await pass(100)
    await settle()
    expect(pushes(GRID_TOPICS.init)).toEqual([
      {
        intervals: [...FALLBACK_INTERVALS],
        calendars: { ...DEFAULT_CALENDARS },
        polling: true,
        source: 'none',
        workspace: null,
        settings: {},
        drawings: {},
        fallback: NIFTY,
        setup: null,
      },
    ])
    // the server answers: its calendars (with the holiday) follow the init; nothing else is sent
    await act(async () => {
      intervals.release(success(INTERVALS))
      holidays.release(success([CHRISTMAS]))
    })
    await settle()
    await settle()
    const calendars = pushes(GRID_TOPICS.calendars) as Record<string, { exceptions: object }>[]
    expect(calendars).toHaveLength(1)
    expect(calendars[0]?.NSE?.exceptions).toEqual({ '2026-12-25': [] })
    // chart sync answering late builds nothing again: the page has its grid
    await act(async () => chartSync?.open(fakePrepared(GRID, 1)))
    await settle()
    expect(pushes(GRID_TOPICS.init)).toHaveLength(1)
    expect(mockDom.mounts).toBe(2)
  })

  test('without chart sync the page opens on NSE_INDEX:NIFTY, and each load of the page gets its init again', async () => {
    await setup()
    await open()
    await load()
    const [init] = pushes(GRID_TOPICS.init) as GridInit[]
    expect(init).toMatchObject({ source: 'none', workspace: null, setup: null, fallback: NIFTY })
    // the WebView reloaded the page on the same host: a new grid, which wants its init
    await load()
    expect(pushes(GRID_TOPICS.init)).toHaveLength(1)
    expect(mockDom.mounts).toBe(1)
  })
})

describe('the top bar', () => {
  test("ready puts NIFTY · 5m · Candles and 'Chart setup comes from OpenAlgo web' in the top bar", async () => {
    chartSync = fakeChartSync({ epoch: 1, status: { kind: 'synced', asOf: null } })
    chartSync.answer = fakePrepared(GRID, 1)
    await setup()
    await open()
    // before ready: no pane line yet, and the sync line already says where the setup comes from
    expect(text('chart-pane-line')).toBe('')
    expect(text('chart-sync-line')).toBe('Chart setup comes from OpenAlgo web')
    await load()
    const opened = await ready()
    expect(opened).toHaveLength(1)
    expect(text('chart-pane-line')).toBe('NIFTY · 5m · Candles')
    expect(text('chart-sync-line')).toBe('Chart setup comes from OpenAlgo web')
    expect(screen.getByTestId('chart-top-bar')).toBeTruthy()
    // a pane that changes is shown as it is now
    await event({ name: 'pane', pane: { ...PANE, interval: '15m', chartType: 'line' } })
    expect(text('chart-pane-line')).toBe('NIFTY · 15m · Line')
    expect(useGridStore.getState().order).toEqual(['p0'])
  })

  test('Settings is in the top bar and opens Settings; the pane overlay holds the first focus and does not grow', async () => {
    await setup()
    await open()
    expect(screen.getByTestId('chart-screen')).toBeTruthy()
    const overlay = screen.getByTestId('pane-overlay')
    expect(overlay.props.hasTVPreferredFocus).toBe(true)
    expect(screen.getByTestId('top-settings').props.hasTVPreferredFocus).toBeFalsy()
    await fireEvent(overlay, 'focus')
    const style = Object.assign({}, ...[screen.getByTestId('pane-overlay').props.style].flat(9))
    expect(style.transform).toEqual([{ scale: 1 }])
    expect(style.borderColor).toBe(tokens.dark.primary)
    await press('top-settings')
    expect(mockRouter.push).toHaveBeenCalledWith('/settings')
    // without chart sync there is no sync line
    expect(text('chart-sync-line')).toBe('')
  })

  test('the screen holds chartMounted while it is mounted', async () => {
    chartSync = fakeChartSync()
    await setup()
    await open()
    expect(chartSync.mounted()).toBe(1)
    await view?.unmount()
    expect(chartSync.mounted()).toBe(0)
  })
})

describe('what the page reports', () => {
  test('ready keeps each pane, the catalog, what was left out and the panes whose settings were refused; a new load starts it over', async () => {
    await setup()
    await open()
    await load()
    await ready({
      ...READY,
      dropped: [{ pane: 'p0', id: 'ema', reason: 'custom_js_off' }],
      settingsRefused: ['p0'],
    })
    const g = useGridStore.getState()
    expect(g.order).toEqual(['p0'])
    expect(g.active).toBe('p0')
    expect(g.panes.p0).toEqual(PANE)
    expect(g.catalog).toEqual(READY.catalog)
    expect(g.dropped).toEqual([{ pane: 'p0', id: 'ema', reason: 'custom_js_off' }])
    expect(g.settingsRefused).toEqual(['p0'])
    await event({ name: 'active', id: 'p0' })
    await event({
      name: 'layout',
      cells: [{ id: 'p0', x: 0, y: 0, w: 800, h: 400 }],
      maximized: null,
      viewport: { w: 800, h: 400 },
    })
    expect(useGridStore.getState()).toMatchObject({
      cells: [{ id: 'p0', x: 0, y: 0, w: 800, h: 400 }],
      maximized: null,
      viewport: { w: 800, h: 400 },
    })
    // the page loads again on its host: nothing of the last grid stands
    await load()
    expect(useGridStore.getState()).toMatchObject({
      panes: {},
      order: [],
      active: null,
      cells: [],
      viewport: null,
      catalog: null,
      dropped: [],
      settingsRefused: [],
    })
  })
})

describe('a page that does not load', () => {
  test('a page not ready in 45 s shows "The chart didn\'t load." and Reload with preferred focus; a load error shows its message', async () => {
    await setup()
    await open()
    await load()
    const timedOut = expectLog('warn', /\[chart\] the chart was not ready in 45 s$/)
    await pass(GRID_READY_TIMEOUT_MS - 100)
    expect(screen.queryByTestId('chart-failed')).toBeNull()
    await pass(100)
    expect(text('chart-failed')).toBe(TIMEOUT_COPY)
    expect(TIMEOUT_COPY).toBe("The chart didn't load.")
    expect(screen.getByTestId('chart-reload').props.hasTVPreferredFocus).toBe(true)
    expect(screen.queryByTestId('pane-overlay')).toBeNull()
    expect(mockDom.host).toBeNull()
    expect(timedOut).toHaveLength(1)

    // Reload: a new page, which waits for its own load and gets its own init
    await press('chart-reload')
    expect(mockDom.mounts).toBe(2)
    expect(screen.queryByTestId('chart-failed')).toBeNull()
    await load()
    expect(pushes(GRID_TOPICS.init)).toHaveLength(1)
    const failed = expectLog(
      'warn',
      /\[chart\] the chart did not load: The grid could not be built\.$/,
    )
    await event({ name: 'error', message: 'The grid could not be built.', load: true })
    expect(text('chart-failed')).toBe('The grid could not be built.')
    expect(screen.getByTestId('chart-reload').props.hasTVPreferredFocus).toBe(true)
    expect(failed).toHaveLength(1)
  })

  test('a killed renderer shows its sentence and Reload; an error after ready is only logged', async () => {
    await setup()
    await open()
    await load()
    await ready()
    const logged = expectLog('warn', /\[chart\] page error: ResizeObserver loop$/)
    await event({ name: 'error', message: 'ResizeObserver loop' })
    expect(screen.queryByTestId('chart-failed')).toBeNull()
    expect(logged).toHaveLength(1)
    await act(async () => host().onGone())
    await pass(20)
    expect(text('chart-failed')).toBe(GONE_COPY)
    expect(screen.getByTestId('chart-reload').props.hasTVPreferredFocus).toBe(true)
  })
})

describe('the epoch', () => {
  test('an epoch change remounts the page once', async () => {
    chartSync = fakeChartSync({ epoch: 1 })
    chartSync.answer = fakePrepared(GRID, 1)
    await setup()
    await open()
    await load()
    await ready()
    expect(mockDom.mounts).toBe(1)
    expect(host().n).toBe(1)

    // an open applied the web's setup again: one new page, under the new epoch
    chartSync.answer = fakePrepared(GRID, 2)
    await act(async () => chartSync?.set({ epoch: 2 }))
    await settle()
    expect(mockDom.mounts).toBe(2)
    // the same epoch again, or another status, is not a new page
    await act(async () => chartSync?.set({ epoch: 2, status: { kind: 'changed' } }))
    await settle()
    expect(mockDom.mounts).toBe(2)
    await load()
    const inits = pushes(GRID_TOPICS.init) as GridInit[]
    expect(inits).toHaveLength(1)
    expect(inits[0]?.setup?.epoch).toBe(2)
    expect(pushes(GRID_TOPICS.init, everything)).toHaveLength(2)
    expect(chartSync.prepared).toBe(2)
    // the new page starts with nothing of the last one in the top bar
    expect(text('chart-pane-line')).toBe('')
  })

  test('a first load that failed while hidden, then an epoch change, builds the new epoch once: back in front makes no third page', async () => {
    chartSync = fakeChartSync({ epoch: 1 })
    chartSync.answer = fakePrepared(GRID, 1)
    await setup()
    await open()
    await setFocus(false)
    await load()
    // its requests waited for the chart, and timed out: it loads again once back in front
    const failed = expectLog('warn', /\[chart\] the chart did not load: timed out$/)
    await event({ name: 'error', message: 'timed out', load: true })
    expect(failed).toHaveLength(1)
    expect(screen.queryByTestId('chart-failed')).toBeNull()
    expect(mockDom.mounts).toBe(1)

    // an apply moved the epoch meanwhile: that is the new page the failed load needed
    chartSync.answer = fakePrepared(GRID, 2)
    await act(async () => chartSync?.set({ epoch: 2 }))
    await settle()
    expect(mockDom.mounts).toBe(2)
    await setFocus(true)
    await settle()
    expect(mockDom.mounts).toBe(2)
    await load()
    const inits = pushes(GRID_TOPICS.init) as GridInit[]
    expect(inits).toHaveLength(1)
    expect(inits[0]?.setup?.epoch).toBe(2)
  })

  test('a prepareGrid answer newer than the page posts no grid.init to it; the page for that epoch gets one', async () => {
    // a slow start: the page is keyed at epoch 0, and prepareGrid applies the stored copy itself
    chartSync = fakeChartSync({ epoch: 0, status: { kind: 'waiting' } })
    chartSync.answer = 'gate'
    await setup()
    await open()
    await load()
    await pass(SOURCE_WAIT_MS - 1_000)
    await act(async () => {
      if (!chartSync) return
      chartSync.answer = fakePrepared(GRID, 1)
      chartSync.set({ epoch: 1, status: { kind: 'synced', asOf: null } })
      chartSync.open(fakePrepared(GRID, 1))
    })
    await settle()
    await pass(SOURCE_WAIT_MS)
    // the epoch-0 page was never built, and the epoch-1 page is built once
    expect(pushes(GRID_TOPICS.init, everything)).toEqual([])
    expect(mockDom.mounts).toBe(2)
    await load()
    const inits = pushes(GRID_TOPICS.init, everything) as GridInit[]
    expect(inits).toHaveLength(1)
    expect(inits[0]).toMatchObject({ source: 'web', setup: { epoch: 1 } })
    await pass(GRID_READY_TIMEOUT_MS / 2)
    expect(mockDom.mounts).toBe(2)
  })
})

describe('the screen in front', () => {
  test('Settings over the chart turns the page off and holds its requests; back in front it is on again and redraws', async () => {
    await setup()
    await open()
    await load()
    await ready()
    await setFocus(false)
    expect(pushes(GRID_TOPICS.visible)).toEqual([false])
    const history = request(1, '/api/v1/history', {
      symbol: 'NIFTY',
      exchange: 'NSE_INDEX',
      interval: '5m',
      start_date: '2026-11-24',
      end_date: '2026-12-01',
    })
    await settle()
    expect(history.reply).toBeNull()
    await setFocus(true)
    await answered()
    expect(pushes(GRID_TOPICS.visible)).toEqual([false, true])
    expect(pushes(GRID_TOPICS.redraw)).toEqual([null])
    expect(history.reply?.status).toBe(200)
  })
})

describe('the grid of four (task 7)', () => {
  const FOUR = (['NIFTY', 'INFY', 'BANKNIFTY', 'RELIANCE'] as const).map((symbol, i) => ({
    ...PANE,
    id: `p${i}`,
    symbol,
    exchange: i === 0 || i === 2 ? 'NSE_INDEX' : 'NSE',
  }))
  /** The page's cells in its own CSS pixels: a 2x2 grid on a page twice the host's size. */
  const VIEWPORT = { w: 1728, h: 884 }
  const CELLS: CellRect[] = [
    { id: 'p0', x: 0, y: 0, w: 862, h: 440 },
    { id: 'p1', x: 866, y: 0, w: 862, h: 440 },
    { id: 'p2', x: 0, y: 444, w: 862, h: 440 },
    { id: 'p3', x: 866, y: 444, w: 862, h: 440 },
  ]
  const styleOf = (id: string) =>
    Object.assign({}, ...[screen.getByTestId(id).props.style].flat(9)) as Record<string, unknown>
  /** The host lays the chart area out at 864 x 442 dp. */
  const hostLaidOut = () =>
    fireEvent(screen.getByTestId('chart-area'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 864, height: 442 } },
    })
  const commands = () => pushes(GRID_TOPICS.command)

  test("a layout event places four overlays at the scaled rects; the active pane's is preferred", async () => {
    await setup()
    await open()
    await load()
    await ready({ ...READY, panes: FOUR, active: 'p1' })
    await hostLaidOut()
    // no cell reported yet: one overlay over the whole chart holds the focus
    expect(screen.getByTestId('pane-overlay').props.hasTVPreferredFocus).toBe(true)
    await event({ name: 'layout', cells: CELLS, maximized: null, viewport: VIEWPORT })
    expect(screen.queryByTestId('pane-overlay')).toBeNull()
    expect(
      ['p0', 'p1', 'p2', 'p3'].map((id) => {
        const s = styleOf(`pane-overlay-${id}`)
        return [id, s.position, s.left, s.top, s.width, s.height]
      }),
    ).toEqual([
      ['p0', 'absolute', 0, 0, 431, 220],
      ['p1', 'absolute', 433, 0, 431, 220],
      ['p2', 'absolute', 0, 222, 431, 220],
      ['p3', 'absolute', 433, 222, 431, 220],
    ])
    expect(
      ['p0', 'p1', 'p2', 'p3'].map(
        (id) => screen.getByTestId(`pane-overlay-${id}`).props.hasTVPreferredFocus,
      ),
    ).toEqual([false, true, false, false])
    // focused, an overlay keeps its size: the ring stays on the cell's edge
    await fireEvent(screen.getByTestId('pane-overlay-p2'), 'focus')
    expect(styleOf('pane-overlay-p2').transform).toEqual([{ scale: 1 }])
    expect(styleOf('pane-overlay-p2').borderWidth).toBe(3)

    // p1 maximized: one overlay, over the whole host
    await event({
      name: 'layout',
      cells: [{ id: 'p1', x: 0, y: 0, w: 1728, h: 884 }],
      maximized: 'p1',
      viewport: VIEWPORT,
    })
    expect(screen.queryAllByTestId(/^pane-overlay-/).map((n) => n.props.testID)).toEqual([
      'pane-overlay-p1',
    ])
    expect(styleOf('pane-overlay-p1')).toMatchObject({ left: 0, top: 0, width: 864, height: 442 })
    expect(useGridStore.getState().maximized).toBe('p1')
  })

  test("focusing p3's overlay posts focus p3 once", async () => {
    await setup()
    await open()
    await load()
    await ready({ ...READY, panes: FOUR, active: 'p1' })
    await hostLaidOut()
    await event({ name: 'layout', cells: CELLS, maximized: null, viewport: VIEWPORT })
    expect(commands()).toEqual([])
    await fireEvent(screen.getByTestId('pane-overlay-p3'), 'focus')
    await fireEvent(screen.getByTestId('pane-overlay-p3'), 'blur')
    await fireEvent(screen.getByTestId('pane-overlay-p3'), 'focus')
    await settle()
    expect(commands()).toEqual([{ op: 'focus', pane: 'p3' }])
    // the page says p3 is active; focus on the pane already active posts nothing
    await event({ name: 'active', id: 'p3' })
    expect(screen.getByTestId('pane-overlay-p3').props.hasTVPreferredFocus).toBe(true)
    await fireEvent(screen.getByTestId('pane-overlay-p3'), 'focus')
    await fireEvent(screen.getByTestId('pane-overlay-p0'), 'focus')
    await settle()
    expect(commands()).toEqual([
      { op: 'focus', pane: 'p3' },
      { op: 'focus', pane: 'p0' },
    ])
    // the top bar names the active pane
    await event({ name: 'active', id: 'p0' })
    expect(text('chart-pane-line')).toBe('NIFTY · 5m · Candles')
  })

  test("with grid8 the top bar says 'Showing 4 of the 8 charts in your OpenAlgo web layout'", async () => {
    const projected = projectGrid(ChartSetupSchema.parse(grid8.data), TV_MAX_PANES)
    expect(TV_MAX_PANES).toBe(4)
    expect(projected.report).toMatchObject({ panesOnWeb: 8, panesShown: 4 })
    chartSync = fakeChartSync({
      epoch: 1,
      report: { drawingsLeftOnWeb: 2, skippedModules: [], panesOnWeb: 8, panesShown: 4 },
    })
    chartSync.answer = fakePrepared(projected, 1)
    await setup()
    await open()
    expect(text('chart-capped-line')).toBe('Showing 4 of the 8 charts in your OpenAlgo web layout')
    expect(textOf(screen.getByTestId('chart-top-bar'))).toContain(
      'Showing 4 of the 8 charts in your OpenAlgo web layout',
    )
    await load()
    // the page gets the four panes the projection kept
    const [init] = pushes(GRID_TOPICS.init) as GridInit[]
    expect(((init?.workspace?.panes ?? []) as { id: string }[]).map((p) => p.id)).toEqual([
      'p0',
      'p1',
      'p2',
      'p3',
    ])
    // a layout the TV picked is not the web's: the line goes with it
    await act(async () => useGridStore.getState().setTvLayout('1x1'))
    expect(screen.queryByTestId('chart-capped-line')).toBeNull()
  })

  test('a web layout that fits says nothing of the cap', async () => {
    chartSync = fakeChartSync({
      epoch: 1,
      report: { drawingsLeftOnWeb: 0, skippedModules: [], panesOnWeb: 2, panesShown: 2 },
    })
    chartSync.answer = fakePrepared(GRID, 1)
    await setup()
    await open()
    expect(screen.queryByTestId('chart-capped-line')).toBeNull()
  })

  test('Layout sits in the top bar before Settings and opens the layout menu; Back closes it', async () => {
    const backs: Array<() => boolean | null | undefined> = []
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_e, h) => {
      const back = h as () => boolean
      backs.push(back)
      return {
        remove: () => {
          backs.splice(backs.indexOf(back), 1)
        },
      }
    })
    await setup()
    await open()
    const bar = screen.getByTestId('chart-top-bar')
    const order = JSON.stringify(bar.children.map((n) => textOf(n)))
    expect(order.indexOf('Layout')).toBeGreaterThan(-1)
    expect(order.indexOf('Layout')).toBeLessThan(order.indexOf('Settings'))
    expect(screen.queryByTestId('layout-menu')).toBeNull()
    await press('top-layout')
    expect(screen.getByTestId('layout-menu')).toBeTruthy()
    expect(screen.getByTestId('layout-web').props.hasTVPreferredFocus).toBe(true)
    let handled: boolean | null | undefined
    await act(async () => {
      handled = backs.at(-1)?.()
    })
    await settle()
    expect(handled).toBe(true)
    expect(screen.queryByTestId('layout-menu')).toBeNull()
    expect(backs).toHaveLength(0)
  })

  const NIFTY_P0 = { ...PANE, id: 'p0' }
  const INFY_P1 = { ...PANE, id: 'p1', symbol: 'INFY', exchange: 'NSE', interval: '15m' }
  /** The shared example's two panes, ready and laid out on the host. */
  async function readyOnTwo() {
    await load()
    await ready({ ...READY, panes: [NIFTY_P0, INFY_P1], active: 'p1' })
    await hostLaidOut()
    await event({
      name: 'layout',
      cells: [
        { id: 'p0', x: 0, y: 0, w: 862, h: 884 },
        { id: 'p1', x: 866, y: 0, w: 862, h: 884 },
      ],
      maximized: null,
      viewport: VIEWPORT,
    })
  }
  /** The trader picks 2 x 2, and the page lays out the p2 and p3 it made. */
  async function pickTwoByTwo() {
    await press('top-layout')
    await press('layout-2x2')
    await event({ name: 'layout', cells: CELLS, maximized: null, viewport: VIEWPORT })
    await answered()
  }

  test('a layout picked while the chart loads changes nothing', async () => {
    chartSync = fakeChartSync({ epoch: 1 })
    chartSync.answer = fakePrepared(GRID, 1)
    await setup()
    await open()
    await load()
    expect(screen.getByTestId('chart-loading')).toBeTruthy()
    await press('top-layout')
    await press('layout-1x1')
    expect(screen.queryByTestId('layout-menu')).toBeNull()
    expect(commands()).toEqual([])
    expect(chartSync.tvChanges).toBe(0)
    await ready({ ...READY, panes: [NIFTY_P0, INFY_P1], active: 'p1' })
    expect(useGridStore.getState().tvLayout).toBe('web')
  })

  test('after an app open the web layout is back', async () => {
    chartSync = fakeChartSync({ epoch: 1 })
    chartSync.answer = fakePrepared(GRID, 1)
    await setup()
    await open()
    await readyOnTwo()

    // the trader picks 2 x 2: a TV change once the page has laid it out
    await press('top-layout')
    await press('layout-2x2')
    expect(screen.queryByTestId('layout-menu')).toBeNull()
    expect(commands()).toEqual([{ op: 'setLayout', preset: '2x2' }])
    expect(chartSync.tvChanges).toBe(0)
    // the page makes p2 and p3; they are filled after the web's NIFTY and INFY: BANKNIFTY, then
    // SENSEX (the server's search has no CRUDEOIL future), at the web's first pane's 5m
    await event({ name: 'layout', cells: CELLS, maximized: null, viewport: VIEWPORT })
    await answered()
    expect(chartSync.tvChanges).toBe(1)
    expect(commands()).toEqual([
      { op: 'setLayout', preset: '2x2' },
      {
        op: 'fill',
        cells: [
          { pane: 'p2', inst: { exchange: 'NSE_INDEX', symbol: 'BANKNIFTY' }, interval: '5m' },
          { pane: 'p3', inst: { exchange: 'BSE_INDEX', symbol: 'SENSEX' }, interval: '5m' },
        ],
      },
    ])
    const searched = seed?.fake.fetch.calls.filter((c) => c.url.endsWith('/api/v1/search'))
    expect(searched?.map((c) => c.body)).toEqual([{ query: 'CRUDEOIL', exchange: 'MCX' }])
    expect(useGridStore.getState().tvLayout).toBe('2x2')

    // an app open applies the web's setup again: a new page, on the web layout
    chartSync.answer = fakePrepared(GRID, 2)
    await act(async () => chartSync?.set({ epoch: 2 }))
    await settle()
    expect(mockDom.mounts).toBe(2)
    expect(useGridStore.getState().tvLayout).toBe('web')
    await load()
    const [init] = pushes(GRID_TOPICS.init) as GridInit[]
    expect(init).toMatchObject({ source: 'web', workspace: GRID.workspace })
    await press('top-layout')
    expect(screen.getByTestId('layout-current-web')).toBeTruthy()
  })

  test.each([
    ['chart sync is off', () => null],
    [
      'the web setup is empty',
      () => {
        const sync = fakeChartSync({ epoch: 1, status: { kind: 'empty' } })
        sync.answer = null
        return sync
      },
    ],
  ])(
    'a long return puts the web layout back when %s (the epoch does not move)',
    async (_name, make) => {
      const changes: Array<(s: AppStateStatus) => void> = []
      jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, h) => {
        changes.push(h as (s: AppStateStatus) => void)
        return { remove: () => changes.splice(changes.indexOf(h as never), 1) }
      })
      chartSync = make()
      await setup()
      await open()
      await readyOnTwo()
      await pickTwoByTwo()
      expect(useGridStore.getState().tvLayout).toBe('2x2')
      const app = async (next: AppStateStatus, away = 0) => {
        if (away > 0) jest.setSystemTime(Date.now() + away)
        await act(async () => {
          for (const fn of [...changes]) fn(next)
        })
        await pass(20)
      }
      // a quick return keeps the TV's layout
      await app('background')
      await app('active', 60_000)
      await pass(LONG_RETURN_WAIT_MS)
      expect(mockDom.mounts).toBe(1)
      expect(useGridStore.getState().tvLayout).toBe('2x2')
      // a long one is an app open: the page is built again over the web's setup
      await app('background')
      await app('active', LONG_BACKGROUND_MS)
      await pass(LONG_RETURN_WAIT_MS)
      expect(mockDom.mounts).toBe(2)
      expect(useGridStore.getState().tvLayout).toBe('web')
      expect(chartSync?.tvClears ?? 1).toBe(1)
      await load()
      expect(pushes(GRID_TOPICS.init)).toHaveLength(1)
    },
  )

  test('a long return with chart sync moving the epoch builds the page once', async () => {
    const changes: Array<(s: AppStateStatus) => void> = []
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, h) => {
      changes.push(h as (s: AppStateStatus) => void)
      return { remove: () => changes.splice(changes.indexOf(h as never), 1) }
    })
    chartSync = fakeChartSync({ epoch: 1 })
    chartSync.answer = fakePrepared(GRID, 1)
    await setup()
    await open()
    await readyOnTwo()
    await pickTwoByTwo()
    await act(async () => {
      for (const fn of [...changes]) fn('background')
    })
    jest.setSystemTime(Date.now() + LONG_BACKGROUND_MS)
    await act(async () => {
      for (const fn of [...changes]) fn('active')
    })
    // chart sync's long open applies the web's setup again within its wait
    chartSync.answer = fakePrepared(GRID, 2)
    await pass(OPEN_WAIT_MS)
    await act(async () => chartSync?.set({ epoch: 2 }))
    await pass(LONG_RETURN_WAIT_MS)
    expect(mockDom.mounts).toBe(2)
    expect(useGridStore.getState().tvLayout).toBe('web')
  })
})

describe('a pane in trouble (task 7b)', () => {
  const FAILED = 'openalgo-charts: history request failed (502)'
  const ERROR = { ...PANE, status: 'error' as const, message: FAILED }
  const setConnection = async (
    patch: Parameters<ReturnType<typeof useConnection.getState>['set']>[0],
  ) => {
    await act(async () => useConnection.getState().set(patch))
    await pass(20)
  }
  const notices = () => screen.queryAllByTestId('pane-notice')

  test("the active pane's error is one line under the top bar with its reason and Reload, which has the focus; Reload redraws that pane; recovery clears it", async () => {
    await setup()
    await open()
    await load()
    await ready({ ...READY, panes: [ERROR] })
    expect(notices()).toHaveLength(1)
    expect(text('pane-notice-text')).toBe('Could not load NIFTY 5m: history request failed (502)')
    expect(screen.getByTestId('pane-notice-text').props.numberOfLines).toBe(1)
    expect(screen.getByTestId('pane-notice-reload').props.hasTVPreferredFocus).toBe(true)
    // over the chart's top edge, no taller than one line of it
    const style = Object.assign({}, ...[screen.getByTestId('pane-notice').props.style].flat(9))
    expect(style).toMatchObject({ position: 'absolute', top: 0, left: 0, right: 0 })
    expect(style.height).toBe(PANE_NOTICE_HEIGHT)
    expect(PANE_NOTICE_HEIGHT).toBeLessThanOrEqual(36)

    await fireEvent(screen.getByTestId('pane-notice-reload'), 'focus')
    await press('pane-notice-reload')
    expect(pushes(GRID_TOPICS.redraw)).toEqual([{ pane: 'p0' }])
    const overlay = screen.getByTestId('pane-overlay')
    await event({ name: 'pane', pane: PANE })
    expect(notices()).toHaveLength(0)
    // Reload had the focus and is gone: the active pane's overlay is made again, and as the
    // preferred one it takes the focus, so the remote is never left without one
    expect(screen.getByTestId('pane-overlay')).not.toBe(overlay)
    expect(screen.getByTestId('pane-overlay').props.hasTVPreferredFocus).toBe(true)
  })

  test('a notice that goes while the focus is elsewhere leaves the focus where it is', async () => {
    await setup()
    await open()
    await load()
    await ready({ ...READY, panes: [ERROR] })
    await fireEvent(screen.getByTestId('pane-notice-reload'), 'focus')
    await fireEvent(screen.getByTestId('pane-notice-reload'), 'blur')
    await fireEvent(screen.getByTestId('top-settings'), 'focus')
    const overlay = screen.getByTestId('pane-overlay')
    await event({ name: 'pane', pane: PANE })
    expect(notices()).toHaveLength(0)
    expect(screen.getByTestId('pane-overlay')).toBe(overlay)
  })

  test("problems on one pane are one notice with the latest reason; a stale or empty pane says so; another pane's problem waits until it is active", async () => {
    await setup()
    await open()
    await load()
    await ready({
      ...READY,
      panes: [PANE, { ...ERROR, id: 'p1', symbol: 'INFY', exchange: 'NSE' }],
    })
    expect(notices()).toHaveLength(0)
    await event({
      name: 'pane',
      pane: { ...ERROR, message: 'openalgo-charts: history request failed (504)' },
    })
    await event({ name: 'pane', pane: ERROR })
    expect(notices()).toHaveLength(1)
    expect(text('pane-notice-text')).toBe('Could not load NIFTY 5m: history request failed (502)')
    await event({ name: 'pane', pane: { ...PANE, status: 'stale', message: FAILED } })
    expect(notices()).toHaveLength(1)
    expect(text('pane-notice-text')).toBe(
      'NIFTY 5m may be out of date: history request failed (502)',
    )
    await event({ name: 'pane', pane: { ...PANE, status: 'empty' } })
    expect(text('pane-notice-text')).toBe('No candles for NIFTY 5m yet')
    await event({ name: 'pane', pane: PANE })
    expect(notices()).toHaveLength(0)
    // p1 is in error: its notice shows once it is the active pane
    await event({ name: 'active', id: 'p1' })
    expect(notices()).toHaveLength(1)
    expect(text('pane-notice-text')).toBe('Could not load INFY 5m: history request failed (502)')
    await press('pane-notice-reload')
    expect(pushes(GRID_TOPICS.redraw)).toEqual([{ pane: 'p1' }])
  })

  // Fix round 1 (finding 1): Android's FocusFinder takes a view as below another only when its top
  // is under the other's top, or its whole rect is under the other's bottom, and its bottom is
  // lower (FocusFinder.isCandidate, FOCUS_DOWN). An overlay that covers the notice holds Reload's
  // rect, so it is never below it, and the pane could not be reached from Reload.
  type Band = { top: number; bottom: number }
  const below = (src: Band, dest: Band) =>
    (src.top < dest.top || src.bottom <= dest.top) && src.bottom < dest.bottom
  const bandOf = (id: string): Band => {
    const s = Object.assign({}, ...[screen.getByTestId(id).props.style].flat(9)) as {
      top: number
      height?: number
      bottom?: number
    }
    return { top: s.top, bottom: s.height === undefined ? 442 - (s.bottom ?? 0) : s.top + s.height }
  }
  /** Reload's band: it sits in the notice, across the chart's top edge. */
  const RELOAD: Band = { top: 0, bottom: PANE_NOTICE_HEIGHT }
  const hostLaidOut = () =>
    fireEvent(screen.getByTestId('chart-area'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 864, height: 442 } },
    })

  test('with a notice up the overlays start under it, so Down from Reload reaches the pane: 1 x 1, the whole chart before the cells, and the top row of 2 x 2', async () => {
    await setup()
    await open()
    await load()
    await ready({ ...READY, panes: [ERROR] })
    await hostLaidOut()
    // before the page lays out its cells: the one overlay over the whole chart
    expect(bandOf('pane-overlay')).toEqual({ top: PANE_NOTICE_HEIGHT, bottom: 442 })
    expect(below(RELOAD, bandOf('pane-overlay'))).toBe(true)
    // 1 x 1
    const viewport = { w: 1728, h: 884 }
    await event({
      name: 'layout',
      cells: [{ id: 'p0', x: 0, y: 0, w: 1728, h: 884 }],
      maximized: null,
      viewport,
    })
    expect(bandOf('pane-overlay-p0')).toEqual({ top: PANE_NOTICE_HEIGHT, bottom: 442 })
    expect(below(RELOAD, bandOf('pane-overlay-p0'))).toBe(true)
    // the pane is ready: its overlay covers its cell again
    await event({ name: 'pane', pane: PANE })
    expect(bandOf('pane-overlay-p0')).toEqual({ top: 0, bottom: 442 })

    // 2 x 2 with p0 in error: the top row starts under the notice, the bottom row is as it was
    await event({ name: 'pane', pane: ERROR })
    await event({
      name: 'layout',
      cells: [
        { id: 'p0', x: 0, y: 0, w: 862, h: 440 },
        { id: 'p1', x: 866, y: 0, w: 862, h: 440 },
        { id: 'p2', x: 0, y: 444, w: 862, h: 440 },
        { id: 'p3', x: 866, y: 444, w: 862, h: 440 },
      ],
      maximized: null,
      viewport,
    })
    expect(['p0', 'p1', 'p2', 'p3'].map((id) => bandOf(`pane-overlay-${id}`))).toEqual([
      { top: PANE_NOTICE_HEIGHT, bottom: 220 },
      { top: PANE_NOTICE_HEIGHT, bottom: 220 },
      { top: 222, bottom: 442 },
      { top: 222, bottom: 442 },
    ])
    for (const id of ['p0', 'p1']) expect(below(RELOAD, bandOf(`pane-overlay-${id}`))).toBe(true)
  })

  test('OpenAlgo reachable again reloads the panes in trouble once; with none in trouble it redraws nothing', async () => {
    await setup()
    await open()
    await load()
    await setConnection({ feed: 'live', brokerSession: 'active' })
    await ready({ ...READY, panes: [ERROR] })
    const reloaded = expectLog('info', /\[chart\] OpenAlgo is reachable again/)
    expect(pushes(GRID_TOPICS.redraw)).toEqual([])
    // OpenAlgo restarts: the feed drops, then comes back
    await setConnection({ feed: 'reconnecting' })
    expect(pushes(GRID_TOPICS.redraw)).toEqual([])
    await setConnection({ feed: 'live' })
    expect(pushes(GRID_TOPICS.redraw)).toEqual([null])
    // still reachable: nothing more
    await setConnection({ feed: 'live', broker: 'zerodha' })
    expect(pushes(GRID_TOPICS.redraw)).toEqual([null])
    // the broker logged in again after 03:00 IST is OpenAlgo reachable again too
    await setConnection({ brokerSession: 'logged_out' })
    await setConnection({ brokerSession: 'active' })
    expect(pushes(GRID_TOPICS.redraw)).toEqual([null, null])
    // the pane recovered: a later return redraws nothing
    await event({ name: 'pane', pane: PANE })
    await setConnection({ feed: 'reconnecting' })
    await setConnection({ feed: 'live' })
    expect(pushes(GRID_TOPICS.redraw)).toEqual([null, null])
    expect(reloaded).toHaveLength(2)
  })
})

describe('nothing secret near the page (Review Focus 5)', () => {
  test("over a full open (init, a history request, a search, socket frames), nothing the gateway posts to the page contains the server origin, the device name, 'Bearer', 'oadr_' or the access token", async () => {
    chartSync = fakeChartSync({ epoch: 1 })
    chartSync.answer = fakePrepared(GRID, 1)
    const { s } = await setup({}, { wsUrl: WS_URL })
    s.ws.last().serverOpen()
    s.ws.last().serverSend(AUTH_OK)
    await pass(0)
    await open()
    await load()
    expect(pushes(GRID_TOPICS.init)).toHaveLength(1)

    const replies: DomReply[] = []
    const history = request(1, '/api/v1/history', {
      apikey: '__native__',
      symbol: 'NIFTY',
      exchange: 'NSE_INDEX',
      interval: '5m',
      start_date: '2026-11-24',
      end_date: '2026-12-01',
    })
    const search = request(2, '/api/v1/search', { apikey: '__native__', query: 'NIFTY' })
    await answered()
    for (const r of [history, search]) if (r.reply) replies.push(r.reply)
    expect(replies.map((r) => r.status)).toEqual([200, 200])

    await sock(1, { op: 'open', url: DOM_WS_URL })
    await send(1, { action: 'authenticate', api_key: '__native__' })
    await send(1, { action: 'subscribe', symbol: 'NIFTY', exchange: 'NSE_INDEX', mode: 1 })
    await settle()
    s.ws.last().serverSend({
      type: 'market_data',
      symbol: 'NIFTY',
      exchange: 'NSE_INDEX',
      mode: 1,
      data: { ltp: 24100.5, ltt: T0 },
    })
    await settle()
    expect(marketData(1)).toEqual([expect.objectContaining({ ltp: 24100.5 })])
    await ready()

    const posted = JSON.stringify([everything, replies])
    for (const secret of [
      ORIGIN,
      '192.168.1.6',
      DEVICE_NAME,
      'Bearer',
      'oadr_',
      s.tokens.accessToken,
      s.tokens.refreshToken,
    ])
      expect({ secret, found: posted.includes(secret) }).toEqual({ secret, found: false })
  })
})
