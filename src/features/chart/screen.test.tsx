// The chart, the signed-in TV's landing screen (TV design 5.3, 6): the grid page in one WebView,
// fed over the bridge by the real services container over a fake OpenAlgo, with chart sync played
// by the test. The page itself is played by the test too (the DOM host is mocked, as on the phone):
// it loads, gets its grid.init, says ready, asks for history and search, and opens its socket.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native'
import type { ComponentProps } from 'react'
import { AppState, type AppStateStatus, BackHandler, TVEventHandler } from 'react-native'
import {
  type ChartSync,
  ChartSyncContext,
  FETCH_IDLE_MS,
  LONG_BACKGROUND_MS,
  OPEN_WAIT_MS,
  TV_MAX_PANES,
} from '~/core/chartsync/contract'
import { createChartSyncController } from '~/core/chartsync/controller'
import { projectGrid } from '~/core/chartsync/projectGrid'
import { ChartSetupSchema } from '~/core/chartsync/schemas'
import { createChartSyncStore, freshRecord } from '~/core/chartsync/store'
import { testFiles } from '~/core/chartsync/testFiles'
import type { ServerProfile } from '~/core/config/profile'
import { profileStorage } from '~/core/config/storage'
import type { XhrLike } from '~/core/http/conditional'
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
import { buildTheme } from '~/ui/theme'
import { focus as focusRing, type as size, tokens } from '~/ui/tokens'
import { FOCUS_ASK_BOUND_MS, FOCUS_ASK_EVERY_MS } from '~/ui/tv/focusAsk'
import fixture from '../../../test/fixtures/chartSync/state-reply.json'
import grid8 from '../../../test/fixtures/chartSync/state-reply-grid8.json'
import { expectLog, keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import {
  type FakeChartSync,
  fakeBase,
  fakeChartSync,
  fakePrepared,
  fakeSetup,
} from '../../../test/helpers/fakeChartSync'
import type { Route, ScriptedReply } from '../../../test/helpers/fakeFetch'
import { AUTH_OK } from '../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { DEVICE_NAME, endpointsFor, ORIGIN, seedSignedIn } from '../../../test/helpers/signedIn'
import { flexRow, textWidth } from '../../../test/helpers/textWidth'
import { optionChainHref, watchlistHref } from './away'
import { ChartScreen, MENU_CLOSE_WAIT_MS, SEARCH_OPEN_GUARD_MS } from './ChartScreen'
import {
  CHART_COPY,
  GONE_COPY,
  gridHint,
  HINT_COPY,
  PANE_HINT,
  paneHint,
  TIMEOUT_COPY,
  TOOL_COPY,
  TOOL_HINT,
  toolHint,
} from './copy'
import { useGridStore } from './gridStore'
import { PANE_NOTICE_HEIGHT } from './PaneNotice'
import { pickForChart } from './pick'
import { TV_DESK_NAME } from './tvDesk'
import { KEEP_AWAKE_TAG } from './useChartKeepAwake'
import {
  GONE_RELOAD_MS,
  GRID_READY_TIMEOUT_MS,
  SNAPSHOT_FLUSH_MS,
  SOURCE_WAIT_MS,
} from './useGridPage'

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
/** expo-keep-awake's native module, as the chart screen drives it (task 10). */
const mockAwake: { on: Set<string>; calls: string[] } = { on: new Set(), calls: [] }
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: async (tag: string) => {
    mockAwake.on.add(tag)
    mockAwake.calls.push(`on:${tag}`)
  },
  deactivateKeepAwake: async (tag: string) => {
    mockAwake.on.delete(tag)
    mockAwake.calls.push(`off:${tag}`)
  },
}))
/**
 * Native view tags, as Android's focus engine names views (`nextFocusUp`): the test renderer has
 * none, so each view gets its own number here, kept with the testID it was made with.
 */
const mockTags = { next: 1, of: new WeakMap<object, number>(), ids: new Map<number, string>() }
jest.mock('~/ui/tv/nativeTag', () => ({
  nativeTag: (view: unknown) => {
    if (view === null || view === undefined) return undefined
    const v = view as { props?: { testID?: string } }
    let tag = mockTags.of.get(v)
    if (tag === undefined) {
      tag = mockTags.next++
      mockTags.of.set(v, tag)
      mockTags.ids.set(tag, String(v.props?.testID))
    }
    return tag
  },
}))

/**
 * The views asked for the focus with react-native-tvos's requestTVFocus (task 9b), by the testID
 * each had when it was asked, in order: the test renderer's views have no such call.
 */
const mockAsks: string[] = []
jest.mock('~/ui/tv/requestTVFocus', () => ({
  requestTVFocus: (view: unknown) => {
    if (view === null || view === undefined) return false
    mockAsks.push(String((view as { props?: { testID?: string } }).props?.testID))
    return true
  },
}))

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

const tree = (sync: ChartSync | null = chartSync) => {
  if (!services) throw new Error('setup first')
  return (
    <ServicesProvider value={services}>
      <ChartSyncContext.Provider value={sync}>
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
  mockAwake.on.clear()
  mockAwake.calls = []
  mockAsks.length = 0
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
        // no grid lines choice on this TV yet: each pane keeps the web's (task 8)
        gridLines: null,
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
        gridLines: null,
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
  test("ready puts the active pane's NIFTY, 5m and Candles in the top bar; a pane that changes is shown as it is now", async () => {
    chartSync = fakeChartSync({ epoch: 1, status: { kind: 'synced', asOf: null } })
    chartSync.answer = fakePrepared(GRID, 1)
    await setup()
    await open()
    // before ready: what each button is, in plain words; no sync note anywhere (ruling M2-R18)
    expect(text('topbar-symbol')).toBe('Symbol')
    expect(screen.queryByTestId('chart-sync-line')).toBeNull()
    await load()
    const opened = await ready()
    expect(opened).toHaveLength(1)
    expect(['topbar-symbol', 'topbar-interval', 'topbar-charttype'].map(text)).toEqual([
      'NIFTY',
      '5m',
      'Candles',
    ])
    expect(screen.getByTestId('chart-top-bar')).toBeTruthy()
    // a pane that changes is shown as it is now
    await event({ name: 'pane', pane: { ...PANE, interval: '15m', chartType: 'line' } })
    expect(['topbar-interval', 'topbar-charttype'].map(text)).toEqual(['15m', 'Line'])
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
    expect(screen.queryByTestId('chart-sync-line')).toBeNull()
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

  test('a page that cannot be shown has its Reload as a pill, which takes the focus (final review, finding 2)', async () => {
    await setup()
    await open()
    await load()
    const timedOut = expectLog('warn', /\[chart\] the chart was not ready in 45 s$/)
    await pass(GRID_READY_TIMEOUT_MS)
    expect(timedOut).toHaveLength(1)
    const look = Object.assign({}, ...[screen.getByTestId('chart-reload').props.style].flat(9))
    expect(look).toMatchObject({
      borderRadius: 999,
      backgroundColor: tokens.dark.secondary,
      borderWidth: 3,
      borderColor: tokens.dark.border,
    })
    expect(text('chart-reload')).toBe('Reload')
    expect(screen.getByTestId('chart-reload').props.hasTVPreferredFocus).toBe(true)
    await press('chart-reload')
    expect(mockDom.mounts).toBe(2)
  })

  test('a killed renderer is built again at once; a second loss within 60 s shows its sentence and Reload; an error after ready is only logged', async () => {
    await setup()
    await open()
    await load()
    await ready()
    const logged = expectLog('warn', /\[chart\] page error: ResizeObserver loop$/)
    await event({ name: 'error', message: 'ResizeObserver loop' })
    expect(screen.queryByTestId('chart-failed')).toBeNull()
    expect(logged).toHaveLength(1)
    const rebuilt = expectLog('warn', /\[chart\] the chart was closed to free memory: built again$/)
    await act(async () => host().onGone())
    await pass(20)
    expect(rebuilt).toHaveLength(1)
    expect(screen.queryByTestId('chart-failed')).toBeNull()
    expect(mockDom.mounts).toBe(2)
    await load()
    await ready()
    await act(async () => host().onGone())
    await pass(20)
    expect(text('chart-failed')).toBe(GONE_COPY)
    expect(screen.getByTestId('chart-reload').props.hasTVPreferredFocus).toBe(true)
    expect(mockDom.mounts).toBe(2)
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
    expect(text('topbar-symbol')).toBe('Symbol')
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
    chartSync = fakeChartSync({ epoch: 0, status: { kind: 'waiting', failed: false } })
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
    // the page says p3 is active; focus on the pane already active posts nothing. The overlays'
    // preferred flags stay as they were made: on the TV a flag turning true is a requestFocus
    // (task 8 fix round 1)
    await event({ name: 'active', id: 'p3' })
    expect(screen.getByTestId('pane-overlay-p3').props.hasTVPreferredFocus).toBe(false)
    expect(screen.getByTestId('pane-overlay-p1').props.hasTVPreferredFocus).toBe(true)
    await fireEvent(screen.getByTestId('pane-overlay-p3'), 'focus')
    await fireEvent(screen.getByTestId('pane-overlay-p0'), 'focus')
    await settle()
    expect(commands()).toEqual([
      { op: 'focus', pane: 'p3' },
      { op: 'focus', pane: 'p0' },
    ])
    // the top bar names the active pane
    await event({ name: 'active', id: 'p0' })
    expect(['topbar-symbol', 'topbar-interval', 'topbar-charttype'].map(text)).toEqual([
      'NIFTY',
      '5m',
      'Candles',
    ])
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
    // the line waits for the chart (task 9a fix round 2)
    expect(screen.queryByTestId('chart-sync-line')).toBeNull()
    await load()
    // the page gets the four panes the projection kept
    const [init] = pushes(GRID_TOPICS.init) as GridInit[]
    expect(((init?.workspace?.panes ?? []) as { id: string }[]).map((p) => p.id)).toEqual([
      'p0',
      'p1',
      'p2',
      'p3',
    ])
    await ready()
    expect(text('chart-capped-line')).toBe('Showing 4 of the 8 charts in your OpenAlgo web layout')
    // one line under the top bar (task 9a: the top bar is the pane's controls now)
    expect(textOf(screen.getByTestId('chart-sync-line'))).toContain(
      'Showing 4 of the 8 charts in your OpenAlgo web layout',
    )
    expect(textOf(screen.getByTestId('chart-top-bar'))).not.toContain('Showing')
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
    // the chart's own Back (task 8) listens from the start; the menu's comes after it, so it is
    // asked first
    const before = backs.length
    await press('top-layout')
    expect(screen.getByTestId('layout-menu')).toBeTruthy()
    expect(screen.getByTestId('layout-web').props.hasTVPreferredFocus).toBe(true)
    expect(backs).toHaveLength(before + 1)
    let handled: boolean | null | undefined
    await act(async () => {
      handled = backs.at(-1)?.()
    })
    await settle()
    expect(handled).toBe(true)
    expect(screen.queryByTestId('layout-menu')).toBeNull()
    expect(backs).toHaveLength(before)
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

  /** The page sends the grid's workspace SNAPSHOT_MS after a TV change (here, the 2 x 2 it made). */
  const TWO_BY_TWO = {
    layout: {
      rows: 2,
      columns: 2,
      preset: '2x2',
      slots: [
        { paneId: 'p0', row: 0, column: 0 },
        { paneId: 'p1', row: 0, column: 1 },
        { paneId: 'p2', row: 1, column: 0 },
        { paneId: 'p3', row: 1, column: 1 },
      ],
    },
    panes: [
      { id: 'p0', symbol: 'NIFTY', exchange: 'NSE_INDEX', interval: '5m' },
      { id: 'p1', symbol: 'INFY', exchange: 'NSE', interval: '15m' },
      { id: 'p2', symbol: 'BANKNIFTY', exchange: 'NSE_INDEX', interval: '5m' },
      { id: 'p3', symbol: 'SENSEX', exchange: 'BSE_INDEX', interval: '5m' },
    ],
    activePaneId: 'p1',
    sync: {},
  }

  test("after an app open the TV's layout stays: the TV's desk keeps it (ruling M2-R13)", async () => {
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
    // the page's snapshot of the grid it made
    await event({ name: 'snapshot', workspace: TWO_BY_TWO })

    // an app open applies the web's setup again: a new page, built from the TV's desk
    chartSync.answer = fakePrepared(GRID, 2)
    await act(async () => chartSync?.set({ epoch: 2 }))
    await settle()
    expect(mockDom.mounts).toBe(2)
    await load()
    const [init] = pushes(GRID_TOPICS.init) as GridInit[]
    expect(init).toMatchObject({ source: 'tv', workspace: TWO_BY_TWO, setup: { epoch: 2 } })
    expect(useGridStore.getState().tvLayout).toBe('2x2')
    await ready({ ...READY, panes: FOUR, active: 'p1' })
    await press('top-layout')
    expect(screen.getByTestId('layout-current-2x2')).toBeTruthy()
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
    "a return, quick or long, keeps the TV's layout when %s (ruling M2-R13)",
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
      const clears = chartSync?.tvClears ?? 0
      const app = async (next: AppStateStatus, away = 0) => {
        if (away > 0) jest.setSystemTime(Date.now() + away)
        await act(async () => {
          for (const fn of [...changes]) fn(next)
        })
        await pass(20)
      }
      for (const away of [60_000, LONG_BACKGROUND_MS]) {
        await app('background')
        await app('active', away)
        await pass(OPEN_WAIT_MS + 2_000)
        expect([away, mockDom.mounts]).toEqual([away, 1])
        expect(useGridStore.getState().tvLayout).toBe('2x2')
      }
      // nothing let the TV's changes go
      expect(chartSync?.tvClears ?? 0).toBe(clears)
    },
  )

  test("a long return with chart sync moving the epoch builds the page once, from the TV's desk", async () => {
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
    await event({ name: 'snapshot', workspace: TWO_BY_TWO })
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
    await pass(OPEN_WAIT_MS + 2_000)
    expect(mockDom.mounts).toBe(2)
    await load()
    expect(pushes(GRID_TOPICS.init)).toEqual([
      expect.objectContaining({ source: 'tv', workspace: TWO_BY_TWO }),
    ])
    expect(useGridStore.getState().tvLayout).toBe('2x2')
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

  // Final review, finding 2: the owner found buttons that "look like plain text at rest" on the
  // TV (task 8); the pills that followed missed both Reloads. The notice's often does not have the
  // focus (the remote is on the top bar, the tools or inside a pane), and then read as one more
  // word of the sentence.
  test("the notice's Reload looks pressable at rest, focused or not: a pill with a soft fill and edge, the large ring when focused (final review, finding 2)", async () => {
    const look = (id: string) =>
      Object.assign({}, ...[screen.getByTestId(id).props.style].flat(9)) as Record<string, unknown>
    const PILL = {
      borderRadius: 999,
      backgroundColor: tokens.dark.secondary,
      borderWidth: 3,
      borderColor: tokens.dark.border,
    }
    await setup()
    await open()
    await load()
    await ready({ ...READY, panes: [ERROR] })
    expect(look('pane-notice-reload')).toMatchObject(PILL)
    expect(screen.getByTestId('pane-notice-reload').props.hasTVPreferredFocus).toBe(true)
    await fireEvent(screen.getByTestId('pane-notice-reload'), 'focus')
    expect(look('pane-notice-reload')).toMatchObject({ borderColor: tokens.dark.primary })
    expect(text('pane-notice-reload')).toBe('Reload')
    await press('pane-notice-reload')
    expect(pushes(GRID_TOPICS.redraw)).toEqual([{ pane: 'p0' }])
    // focus elsewhere when the notice comes: it is still a pill, not a word of the sentence
    await event({ name: 'pane', pane: PANE })
    await fireEvent(screen.getByTestId('top-settings'), 'focus')
    await event({ name: 'pane', pane: ERROR })
    expect(screen.getByTestId('pane-notice-reload').props.hasTVPreferredFocus).not.toBe(true)
    expect(look('pane-notice-reload')).toMatchObject(PILL)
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

/** Every Back listener, as Android keeps them: the newest is asked first. */
let backs: Array<() => boolean | null | undefined>
/** Every remote key listener (useTVEventHandler). */
let keys: Array<(e: { eventType: string; eventKeyAction?: number }) => void>
/** Listens as Android does: every Back listener and every remote key listener, kept here. */
function listenRemote() {
  backs = []
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_e, h) => {
    const back = h as () => boolean
    backs.push(back)
    return {
      remove: () => {
        const at = backs.indexOf(back)
        if (at !== -1) backs.splice(at, 1)
      },
    }
  })
  keys = []
  jest.spyOn(TVEventHandler, 'addListener').mockImplementation((cb) => {
    const key = cb as (typeof keys)[number]
    keys.push(key)
    return {
      remove: () => {
        const at = keys.indexOf(key)
        if (at !== -1) keys.splice(at, 1)
      },
    } as ReturnType<typeof TVEventHandler.addListener>
  })
}
/**
 * Android's Back (the phone's BackHandler.mockPressBack, which this React Native no longer has):
 * the newest listener first, until one handles it. True when one did; false is the app leaving.
 */
async function pressBack(): Promise<boolean> {
  let handled = false
  await act(async () => {
    for (const back of [...backs].reverse()) {
      if (back()) {
        handled = true
        return
      }
    }
  })
  await settle()
  return handled
}
/** A key on the remote: its key down, or with `1` its key up. */
async function tv(eventType: string, eventKeyAction = 0) {
  await act(async () => {
    for (const key of [...keys]) key({ eventType, eventKeyAction })
  })
  await settle()
}

describe('inside a pane, and the chart tools (task 8, rulings M2-R16 and M2-R17)', () => {
  const FOUR = (['NIFTY', 'INFY', 'BANKNIFTY', 'RELIANCE'] as const).map((symbol, i) => ({
    ...PANE,
    id: `p${i}`,
    symbol,
    exchange: i === 0 || i === 2 ? 'NSE_INDEX' : 'NSE',
  }))
  const VIEWPORT = { w: 1728, h: 884 }
  const CELLS: CellRect[] = [
    { id: 'p0', x: 0, y: 0, w: 862, h: 440 },
    { id: 'p1', x: 866, y: 0, w: 862, h: 440 },
    { id: 'p2', x: 0, y: 444, w: 862, h: 440 },
    { id: 'p3', x: 866, y: 444, w: 862, h: 440 },
  ]
  const commands = () => pushes(GRID_TOPICS.command)
  const hint = () => text('chart-hint')
  const overlayIds = () =>
    screen.queryAllByTestId(/^pane-overlay-/).map((n) => String(n.props.testID))
  /** The chart tools, which act on the chart (ruling M2-R17). */
  const TOOLS = ['chart-tool-zoom-in', 'chart-tool-zoom-out', 'chart-tool-reset', 'chart-tool-grid']
  /** The whole bottom row: the screens it opens at its left (ruling M3-R1), then the tools. */
  const ROW = ['tool-watchlist', 'tool-optionchain', ...TOOLS]
  /** The view a control names as its native Up (Android's nextFocusUp), by its testID. */
  const upOf = (id: string) =>
    mockTags.ids.get(screen.getByTestId(id).props.nextFocusUp as number) ?? null
  /** Each pane overlay's preferred flag (on the TV a flag turning true is a requestFocus). */
  const preferredFlags = () =>
    Object.fromEntries(
      ['p0', 'p1', 'p2', 'p3'].map((id) => [
        id,
        screen.getByTestId(`pane-overlay-${id}`).props.hasTVPreferredFocus === true,
      ]),
    )
  /** No flag went from false to true between two looks. */
  const noneTurnedOn = (before: Record<string, boolean>, after: Record<string, boolean>) =>
    Object.keys(before).filter((id) => !before[id] && after[id])

  beforeEach(listenRemote)
  const hostLaidOut = () =>
    fireEvent(screen.getByTestId('chart-area'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 864, height: 442 } },
    })
  /** A 2 x 2 grid, ready and laid out, with `active` the page's active pane. */
  async function readyOnFour(active = 'p1', info: Partial<GridReady> = {}) {
    await setup()
    await open()
    await load()
    await ready({ ...READY, panes: FOUR, active, ...info })
    await hostLaidOut()
    await event({ name: 'layout', cells: CELLS, maximized: null, viewport: VIEWPORT })
  }
  /** The focus engine puts the focus on a pane: the page makes it the active one. */
  async function focusPane(id: string) {
    await fireEvent(screen.getByTestId(`pane-overlay-${id}`), 'focus')
    await settle()
    await event({ name: 'active', id })
  }

  /**
   * Android TV's focus as react-native-tvos 0.88.1 drives it (a fake engine; task 11b). OK is
   * KEYCODE_DPAD_CENTER: a key down and a key up to the JS listeners (useTVEventHandler, with key
   * down events on), and a press in and a press out on the focused view (ReactViewGroup.onKeyDown
   * and onKeyUp: a Pressable's onPress comes with the press out). A focused view that goes leaves
   * the focus to Android, which gives it to the first focusable on screen (the top bar's symbol);
   * a view made preferred then takes it. Both focus events reach JS after the native frame, one
   * after the other, before React draws again.
   */
  const engine: { on: ReturnType<typeof screen.getByTestId> | null } = { on: null }
  const isMounted = (el: unknown) => screen.queryAllByTestId(/./).includes(el as never)
  const preferredNow = () =>
    screen.queryAllByTestId(/./).filter((n) => n.props.hasTVPreferredFocus === true)
  async function focusOn(id: string) {
    engine.on = screen.getByTestId(id)
    await fireEvent(engine.on, 'focus')
    await settle()
  }
  async function okKey() {
    const el = engine.on
    if (el === null) throw new Error('nothing has the focus')
    const before = new Set(preferredNow())
    await tv('select', 0)
    await act(async () => el.props.onPressIn?.({ nativeEvent: {} }))
    await tv('select', 1)
    await act(async () => el.props.onPressOut?.({ nativeEvent: {} }))
    await settle()
    const made = preferredNow().filter((n) => !before.has(n))
    const lost = !isMounted(el)
    if (!lost && made.length === 0) return
    const first = screen.getByTestId('topbar-symbol')
    const next = made.at(-1) ?? null
    await act(async () => {
      if (lost) first.props.onFocus?.({ nativeEvent: {} })
      next?.props.onFocus?.({ nativeEvent: {} })
    })
    await settle()
    engine.on = next ?? (lost ? first : el)
  }

  test('OK on a focused pane in the grid enters it, and OK inside opens the pane menu: real key events, the focus never leaves the pane (task 11b)', async () => {
    await readyOnFour('p0')
    await focusPane('p1')
    await focusOn('pane-overlay-p1')
    expect(hint()).toBe(gridHint({ top: true, bottom: false }))
    const overlay = screen.getByTestId('pane-overlay-p1')
    await okKey()
    // inside p1: its own overlay is the view that has the focus, and it keeps it
    expect(hint()).toBe(PANE_HINT)
    expect(screen.getByTestId('pane-entered-p1')).toBe(overlay)
    expect(engine.on).toBe(overlay)
    // OK again: the pane menu, the focus in it
    await okKey()
    expect(screen.getByTestId('pane-menu')).toBeTruthy()
    expect(engine.on?.props.testID).toBe('pane-menu-symbol')
    expect(hint()).toBe(HINT_COPY.menu)
  })

  test('Select on p1 traps focus in p1 and shows the hint: its own overlay, never a new view, names itself as the next focus every way (task 11b)', async () => {
    await readyOnFour('p0')
    // a top-row pane of 2 x 2 (task 9a: the hint is true for the pane's place)
    expect(hint()).toBe(gridHint({ top: true, bottom: false }))
    expect(gridHint({ top: true, bottom: false })).toBe('OK: open chart · Down: move · Up: top bar')
    // Down from a bottom-row pane lands on Watchlist, the row's first button (from task 5's review)
    expect(HINT_COPY.grid).toBe('OK: open chart · Down: watchlist and tools · Up: top bar')
    await focusPane('p1')
    const overlay = screen.getByTestId('pane-overlay-p1')
    await press('pane-overlay-p1')
    // the pane's one focusable view: the overlay that had the focus, so the focus never leaves it
    const inside = screen.getByTestId('pane-entered-p1')
    expect(inside).toBe(overlay)
    expect(screen.getAllByTestId(/^pane-entered-/)).toHaveLength(1)
    // the focus engine keeps the focus on it in all four directions: its own view is its next
    const self = inside.props.nextFocusUp as number
    expect(mockTags.ids.get(self)).toBe('pane-overlay-p1')
    expect(inside.props).toMatchObject({
      nextFocusUp: self,
      nextFocusDown: self,
      nextFocusLeft: self,
      nextFocusRight: self,
    })
    // over p1's cell, scaled as its overlay was
    const style = Object.assign({}, ...[inside.props.style].flat(9)) as Record<string, unknown>
    expect(style).toMatchObject({
      position: 'absolute',
      left: 433,
      top: 0,
      width: 431,
      height: 220,
    })
    // nothing else in the chart takes the focus while the pane has it
    expect(overlayIds()).toEqual([])
    expect(hint()).toBe(PANE_HINT)
    // the app's own form, as every other hint (from the owner's TV, 2026-12-02 02:36 IST)
    expect(PANE_HINT).toBe('OK: menu · Left/Right: scroll · Up/Down: zoom · Back: grid')
    // entering asks the page for nothing
    expect(commands()).toEqual([{ op: 'focus', pane: 'p1' }])
  })

  test('Back leaves the pane: the grid again, the focus still on that pane; Back in the grid is the app leaving', async () => {
    await readyOnFour('p0')
    await focusPane('p1')
    await press('pane-overlay-p1')
    const inside = screen.getByTestId('pane-entered-p1')
    expect(await pressBack()).toBe(true)
    expect(screen.queryByTestId('pane-entered-p1')).toBeNull()
    expect(overlayIds()).toEqual([
      'pane-overlay-p0',
      'pane-overlay-p1',
      'pane-overlay-p2',
      'pane-overlay-p3',
    ])
    // p1's overlay is the view that had the focus inside the pane: it keeps it, with no trap
    const p1 = screen.getByTestId('pane-overlay-p1')
    expect(p1).toBe(inside)
    expect(p1.props.nextFocusUp).toBeUndefined()
    // the overlays made again take nothing from it
    expect(
      ['p0', 'p2', 'p3'].map(
        (id) => screen.getByTestId(`pane-overlay-${id}`).props.hasTVPreferredFocus,
      ),
    ).toEqual([false, false, false])
    expect(hint()).toBe(gridHint({ top: true, bottom: false }))
    // the grid, nothing maximized: Android's own Back, which leaves the app (never a sign-out)
    expect(await pressBack()).toBe(false)
    expect(commands()).toEqual([{ op: 'focus', pane: 'p1' }])
  })

  test('a TV `left` in the pane posts pan p1 −1; the other arrows scroll and zoom; a key up is nothing', async () => {
    await readyOnFour('p0')
    await focusPane('p1')
    // in the grid the arrows are the focus engine's
    await tv('left')
    await tv('down')
    expect(commands()).toEqual([{ op: 'focus', pane: 'p1' }])
    await press('pane-overlay-p1')
    await tv('left')
    expect(commands().at(-1)).toEqual({ op: 'pan', pane: 'p1', dir: -1 })
    await tv('left', 1)
    await tv('right')
    await tv('up')
    await tv('down')
    expect(commands().slice(1)).toEqual([
      { op: 'pan', pane: 'p1', dir: -1 },
      { op: 'pan', pane: 'p1', dir: 1 },
      { op: 'zoom', pane: 'p1', dir: 1 },
      { op: 'zoom', pane: 'p1', dir: -1 },
    ])
    // held down, Left repeats: each key down is one more pan
    for (let i = 0; i < 5; i++) await tv('left')
    expect(
      commands().filter(
        (c) => JSON.stringify(c) === JSON.stringify({ op: 'pan', pane: 'p1', dir: -1 }),
      ),
    ).toHaveLength(6)
    // Select in the pane is the pane menu's (task 9): no command
    const n = commands().length
    await press('pane-entered-p1')
    expect(commands()).toHaveLength(n)
  })

  test('Play/Pause maximizes the focused pane and again restores it; Back in the grid restores a maximized pane', async () => {
    await readyOnFour('p0')
    await focusPane('p2')
    await tv('playPause')
    expect(commands().at(-1)).toEqual({ op: 'maximize', pane: 'p2' })
    await event({
      name: 'layout',
      cells: [{ id: 'p2', x: 0, y: 0, w: 1728, h: 884 }],
      maximized: 'p2',
      viewport: VIEWPORT,
    })
    expect(overlayIds()).toEqual(['pane-overlay-p2'])
    // Back goes one step: the grid of four again, and the app stays
    expect(await pressBack()).toBe(true)
    expect(commands().at(-1)).toEqual({ op: 'maximize', pane: null })
    await event({ name: 'layout', cells: CELLS, maximized: null, viewport: VIEWPORT })
    await tv('playPause')
    expect(commands().at(-1)).toEqual({ op: 'maximize', pane: 'p2' })
    await event({
      name: 'layout',
      cells: [{ id: 'p2', x: 0, y: 0, w: 1728, h: 884 }],
      maximized: 'p2',
      viewport: VIEWPORT,
    })
    await tv('playPause')
    expect(commands().at(-1)).toEqual({ op: 'maximize', pane: null })
  })

  test("a full-screen pane's hints say what Back does there: inside it Back is done and the pane stays full screen, then Back brings all panes back, each Back as the hint says (task 9d, from the owner's TV)", async () => {
    await readyOnFour('p0')
    await focusPane('p2')
    // not full screen: the owner's words (ruling M2-R17)
    expect(hint()).toBe(gridHint({ top: false, bottom: true }))
    await press('pane-overlay-p2')
    expect(hint()).toBe(PANE_HINT)
    // the owner's way on the TV: the pane menu's Full screen, from inside the pane
    await press('pane-entered-p2')
    await press('pane-menu-fullscreen')
    expect(commands().at(-1)).toEqual({ op: 'maximize', pane: 'p2' })
    await event({
      name: 'layout',
      cells: [{ id: 'p2', x: 0, y: 0, w: 1728, h: 884 }],
      maximized: 'p2',
      viewport: VIEWPORT,
    })
    await pass(MENU_CLOSE_WAIT_MS)
    await fireEvent(screen.getByTestId('pane-entered-p2'), 'focus')
    await settle()
    expect(screen.queryByTestId('pane-menu')).toBeNull()
    // inside the full-screen pane: Back is done there, never "grid"
    expect(hint()).toBe(paneHint({ full: true }))
    expect(hint()).toBe('OK: menu · Left/Right: scroll · Up/Down: zoom · Back: done')
    // Back: out of the pane, which stays full screen (no restore asked), the focus on its overlay
    const n = commands().length
    expect(await pressBack()).toBe(true)
    expect(commands()).toHaveLength(n)
    expect(screen.queryByTestId('pane-entered-p2')).toBeNull()
    expect(overlayIds()).toEqual(['pane-overlay-p2'])
    // the full-screen pane's own hint names Back, the way to the other panes
    expect(hint()).toBe(gridHint({ top: true, bottom: true, full: true }))
    expect(hint()).toBe(
      'OK: open chart · Down: watchlist and tools · Up: top bar · Back: all panes',
    )
    // Back: all the panes again, as the hint said, and the app stays
    expect(await pressBack()).toBe(true)
    expect(commands().at(-1)).toEqual({ op: 'maximize', pane: null })
    await event({ name: 'layout', cells: CELLS, maximized: null, viewport: VIEWPORT })
    expect(overlayIds()).toEqual([
      'pane-overlay-p0',
      'pane-overlay-p1',
      'pane-overlay-p2',
      'pane-overlay-p3',
    ])
    expect(hint()).toBe(gridHint({ top: false, bottom: true }))
    // inside it again, not full screen: the owner's words again
    await press('pane-overlay-p2')
    expect(hint()).toBe(PANE_HINT)
    // full screen by Play/Pause from the grid: the same two hints
    expect(await pressBack()).toBe(true)
    await tv('playPause')
    expect(commands().at(-1)).toEqual({ op: 'maximize', pane: 'p2' })
    await event({
      name: 'layout',
      cells: [{ id: 'p2', x: 0, y: 0, w: 1728, h: 884 }],
      maximized: 'p2',
      viewport: VIEWPORT,
    })
    expect(hint()).toBe(gridHint({ top: true, bottom: true, full: true }))
    await press('pane-overlay-p2')
    expect(hint()).toBe(paneHint({ full: true }))
  })

  test('a grid of one has no full screen: its hints keep their words, inside the pane and out (task 9d)', async () => {
    await setup()
    await open()
    await load()
    await ready()
    await hostLaidOut()
    const ONE = [{ id: 'p0', x: 0, y: 0, w: 1728, h: 884 }]
    await event({ name: 'layout', cells: ONE, maximized: null, viewport: VIEWPORT })
    await focusPane('p0')
    expect(hint()).toBe(HINT_COPY.grid)
    await press('pane-overlay-p0')
    expect(hint()).toBe(PANE_HINT)
    // Play/Pause asks; the page answers a grid of one with no full screen, so nothing changes
    await tv('playPause')
    expect(hint()).toBe(PANE_HINT)
    // even a page's word that its one pane is maximized: there is no other pane to bring back
    await event({ name: 'layout', cells: ONE, maximized: 'p0', viewport: VIEWPORT })
    expect(useGridStore.getState().maximized).toBe('p0')
    expect(hint()).toBe(PANE_HINT)
    expect(await pressBack()).toBe(true)
    expect(hint()).toBe(HINT_COPY.grid)
  })

  test('Menu in the grid takes the focus to the top bar; Back there returns it to the pane', async () => {
    await readyOnFour('p0')
    await focusPane('p3')
    const layout = screen.getByTestId('top-layout')
    expect(layout.props.hasTVPreferredFocus).toBeFalsy()
    await tv('menu')
    expect(screen.getByTestId('top-layout')).not.toBe(layout)
    expect(screen.getByTestId('top-layout').props.hasTVPreferredFocus).toBe(true)
    await fireEvent(screen.getByTestId('top-layout'), 'focus')
    expect(hint()).toBe(HINT_COPY.topBarOpen)
    const overlay = screen.getByTestId('pane-overlay-p3')
    expect(await pressBack()).toBe(true)
    // the overlays are made again, and p3's, the active pane's, takes the focus
    expect(screen.getByTestId('pane-overlay-p3')).not.toBe(overlay)
    expect(screen.getByTestId('pane-overlay-p3').props.hasTVPreferredFocus).toBe(true)
    await fireEvent(screen.getByTestId('pane-overlay-p3'), 'focus')
    expect(hint()).toBe(gridHint({ top: false, bottom: true }))
  })

  // 0.1.1, the owner's TV (3 December): with the bottom-left pane active, Down from Indicators
  // (over the top-right pane) moved the focus to the top-right pane and made it active.
  /** The top bar's buttons, left to right. */
  const TOP_BAR = [
    'topbar-symbol',
    'topbar-interval',
    'topbar-charttype',
    'topbar-indicators',
    'top-layout',
    'top-settings',
  ]
  /** The view a control names as its native Down (Android's nextFocusDown), by its testID. */
  const downOf = (id: string) =>
    mockTags.ids.get(screen.getByTestId(id).props.nextFocusDown as number) ?? null

  test("Down from any top bar button goes to the active pane, not the pane under it: each button names the active pane's overlay as its native Down (0.1.1)", async () => {
    await readyOnFour('p0')
    await focusPane('p2')
    await fireEvent(screen.getByTestId('topbar-indicators'), 'focus')
    await settle()
    expect(TOP_BAR.map(downOf)).toEqual(TOP_BAR.map(() => 'pane-overlay-p2'))
    // the hint stays true: Down goes to the chart's active pane
    expect(hint()).toBe(HINT_COPY.topBar)
    expect(HINT_COPY.topBar).toBe('OK: change · Left/Right: move · Down: chart')
    // Back from the top bar makes the overlays again: the top bar names the new view
    const old = screen.getByTestId('topbar-indicators').props.nextFocusDown
    expect(await pressBack()).toBe(true)
    expect(screen.getByTestId('topbar-indicators').props.nextFocusDown).not.toBe(old)
    expect(TOP_BAR.map(downOf)).toEqual(TOP_BAR.map(() => 'pane-overlay-p2'))
    // the pane the focus moved to, before the page's answer: the top bar acts on it, Down goes there
    await fireEvent(screen.getByTestId('pane-overlay-p1'), 'focus')
    await settle()
    expect(TOP_BAR.map(downOf)).toEqual(TOP_BAR.map(() => 'pane-overlay-p1'))
  })

  test('Down from the top bar asks the active pane for the focus as it is, again every 100 ms up to 1.5 s until it has it; nothing is made again and no other pane is made active (0.1.1)', async () => {
    await readyOnFour('p0')
    await focusPane('p2')
    await fireEvent(screen.getByTestId('topbar-indicators'), 'focus')
    await settle()
    const overlay = screen.getByTestId('pane-overlay-p2')
    const n = commands().length
    mockAsks.length = 0
    await tv('down')
    expect(mockAsks).toEqual(['pane-overlay-p2'])
    await pass(FOCUS_ASK_EVERY_MS)
    expect(mockAsks).toEqual(['pane-overlay-p2', 'pane-overlay-p2'])
    // the active pane reports the focus: the ask is over, and that pane stays the active one
    await fireEvent(overlay, 'focus')
    await settle()
    await pass(FOCUS_ASK_BOUND_MS)
    expect(mockAsks).toHaveLength(2)
    expect(screen.getByTestId('pane-overlay-p2')).toBe(overlay)
    expect(commands()).toHaveLength(n)
    expect(useGridStore.getState().active).toBe('p2')
    expect(hint()).toBe(gridHint({ top: false, bottom: true }))

    // from Layout, with no report at all: asked every 100 ms, and no more once 1.5 s have passed
    await fireEvent(screen.getByTestId('top-layout'), 'focus')
    await settle()
    mockAsks.length = 0
    await tv('down')
    await pass(FOCUS_ASK_BOUND_MS + 500)
    expect(mockAsks).toEqual(
      Array.from({ length: FOCUS_ASK_BOUND_MS / FOCUS_ASK_EVERY_MS }, () => 'pane-overlay-p2'),
    )
    expect(commands()).toHaveLength(n)
  })

  // 0.1.1 review: the line under the top bar (the active pane's notice, or chart sync's line) has a
  // button the remote must still reach from the top bar, and Down from it goes to the active pane,
  // never the pane under it (which would make that pane active and take the notice away).
  test("with the active pane's notice showing, Down from the top bar stops on its Reload and Down from Reload goes to the active pane; once it goes, Down goes to the pane again (0.1.1)", async () => {
    const p2 = FOUR[2] as (typeof FOUR)[number]
    await readyOnFour('p0')
    await focusPane('p2')
    await fireEvent(screen.getByTestId('topbar-indicators'), 'focus')
    await settle()
    // a problem on the active pane (bottom left) while the focus is in the top bar
    await event({ name: 'pane', pane: { ...p2, status: 'error', message: 'history (502)' } })
    expect(screen.getByTestId('pane-notice-reload').props.hasTVPreferredFocus).toBeFalsy()
    expect(TOP_BAR.map(downOf)).toEqual(TOP_BAR.map(() => 'pane-notice-reload'))
    expect(downOf('pane-notice-reload')).toBe('pane-overlay-p2')
    expect(hint()).toBe('OK: change · Left/Right: move · Down: reload')
    const n = commands().length
    mockAsks.length = 0
    await tv('down')
    expect(mockAsks).toEqual(['pane-notice-reload'])
    await fireEvent(screen.getByTestId('topbar-indicators'), 'blur')
    await fireEvent(screen.getByTestId('pane-notice-reload'), 'focus')
    await settle()
    expect(hint()).toBe(HINT_COPY.reload)
    await pass(FOCUS_ASK_BOUND_MS)
    expect(mockAsks).toEqual(['pane-notice-reload'])
    // Down from Reload: the focus engine's move, to the active pane Reload names; nothing is asked
    // from here (a Down from the top bar whose focus report came first would look the same)
    await tv('down')
    await pass(FOCUS_ASK_BOUND_MS)
    expect(mockAsks).toEqual(['pane-notice-reload'])
    await fireEvent(screen.getByTestId('pane-notice-reload'), 'blur')
    await fireEvent(screen.getByTestId('pane-overlay-p2'), 'focus')
    await settle()
    expect(useGridStore.getState().active).toBe('p2')
    expect(commands()).toHaveLength(n)
    // the pane is ready again: no notice, and the top bar names the active pane once more
    await event({ name: 'pane', pane: p2 })
    expect(screen.queryByTestId('pane-notice')).toBeNull()
    expect(TOP_BAR.map(downOf)).toEqual(TOP_BAR.map(() => 'pane-overlay-p2'))
    await fireEvent(screen.getByTestId('topbar-indicators'), 'focus')
    await settle()
    expect(hint()).toBe(HINT_COPY.topBar)
  })

  test("with chart sync's Sync now showing, Down from the top bar stops on it and Down from it goes to the active pane; a line with no button is passed by (0.1.1)", async () => {
    chartSync = fakeChartSync({ epoch: 1 })
    const sync = chartSync
    await readyOnFour('p0')
    await focusPane('p2')
    await fireEvent(screen.getByTestId('top-layout'), 'focus')
    await settle()
    await act(async () => sync.set({ status: { kind: 'changed' } }))
    expect(TOP_BAR.map(downOf)).toEqual(TOP_BAR.map(() => 'chart-sync-now'))
    expect(downOf('chart-sync-now')).toBe('pane-overlay-p2')
    expect(hint()).toBe('OK: open · Left/Right: move · Down: sync now')
    mockAsks.length = 0
    await tv('down')
    expect(mockAsks).toEqual(['chart-sync-now'])
    await fireEvent(screen.getByTestId('top-layout'), 'blur')
    await fireEvent(screen.getByTestId('chart-sync-now'), 'focus')
    await settle()
    expect(hint()).toBe(HINT_COPY.syncNow)
    // Down from Sync now: the focus engine's move to the active pane; nothing asked from here
    await tv('down')
    await pass(FOCUS_ASK_BOUND_MS)
    expect(mockAsks).toEqual(['chart-sync-now'])
    await fireEvent(screen.getByTestId('chart-sync-now'), 'blur')
    await fireEvent(screen.getByTestId('pane-overlay-p2'), 'focus')
    await settle()
    // a sentence Sync now cannot help: no button on the line, and Down goes to the active pane
    await act(async () => sync.set({ status: { kind: 'no_scope', message: null } }))
    expect(screen.getByTestId('chart-sync-line')).toBeTruthy()
    expect(TOP_BAR.map(downOf)).toEqual(TOP_BAR.map(() => 'pane-overlay-p2'))
    await fireEvent(screen.getByTestId('top-layout'), 'focus')
    await settle()
    expect(hint()).toBe(HINT_COPY.topBarOpen)
    mockAsks.length = 0
    await tv('down')
    expect(mockAsks).toEqual(['pane-overlay-p2'])
  })

  test('Down from the top bar while the chart loads asks the loading cover, which stands for the panes: the focus engine takes the nearest view, the cover (0.1.1)', async () => {
    await setup()
    await open()
    await load()
    await fireEvent(screen.getByTestId('top-layout'), 'focus')
    await settle()
    expect(['top-layout', 'top-settings'].map(downOf)).toEqual([null, null])
    mockAsks.length = 0
    await tv('down')
    expect(mockAsks).toEqual(['pane-overlay'])
    await fireEvent(screen.getByTestId('pane-overlay'), 'focus')
    await settle()
    expect(hint()).toBe(HINT_COPY.cover)
    await pass(FOCUS_ASK_BOUND_MS)
    expect(mockAsks).toEqual(['pane-overlay'])
  })

  test('with Settings over the chart the remote is not the chart’s: Back and the keys go elsewhere', async () => {
    await readyOnFour('p0')
    await focusPane('p2')
    await tv('playPause')
    await event({
      name: 'layout',
      cells: [{ id: 'p2', x: 0, y: 0, w: 1728, h: 884 }],
      maximized: 'p2',
      viewport: VIEWPORT,
    })
    const n = commands().length
    await setFocus(false)
    expect(await pressBack()).toBe(false)
    await tv('playPause')
    await tv('menu')
    expect(commands()).toHaveLength(n)
  })

  test('the chart tools sit under the chart, one row in order after Watchlist and Option chain, and act on the active pane', async () => {
    await readyOnFour('p0')
    const tools = TOOLS.slice(0, 3)
    // Watchlist and Option chain at the row's left, before the tools (ruling M3-R1)
    expect(ROW.map(text)).toEqual([
      'Watchlist',
      'Option chain',
      'Zoom in',
      'Zoom out',
      'Reset view',
      'Grid lines: On',
    ])
    expect(CHART_COPY.watchlist).toBe('Watchlist')
    expect(TOOL_COPY.gridLines(false)).toBe('Grid lines: Off')
    const row = screen.getByTestId('chart-toolbar')
    expect(row.children.map((c) => (c as { props: { testID?: string } }).props.testID)).toEqual(ROW)
    // the screen's order: the top bar, the chart, the tools, the hint line
    expect(
      screen
        .getByTestId('screen')
        .children.map((c) => (c as { props: { testID?: string } }).props.testID),
    ).toEqual(['chart-top-bar', 'chart-area', 'chart-toolbar', 'chart-hint'])

    await focusPane('p2')
    for (const id of tools) await press(id)
    expect(commands().slice(1)).toEqual([
      { op: 'zoom', pane: 'p2', dir: 1 },
      { op: 'zoom', pane: 'p2', dir: -1 },
      { op: 'fit', pane: 'p2' },
    ])
    // the large focus ring, as every control has it
    await fireEvent(screen.getByTestId('chart-tool-zoom-in'), 'focus')
    const style = Object.assign(
      {},
      ...[screen.getByTestId('chart-tool-zoom-in').props.style].flat(9),
    ) as Record<string, unknown>
    expect(style).toMatchObject({ borderWidth: 3, borderColor: tokens.dark.primary })
    expect(hint()).toBe(HINT_COPY.toolbar)
    // Left and Right move along the row: every hint in it says so (Milestone 3, task 5)
    expect(HINT_COPY.toolbar).toBe('OK: apply · Left/Right: move · Up: back to the chart')
  })

  test('before the chart is ready the tools do nothing; Watchlist works all the time', async () => {
    await setup()
    await open()
    await load()
    await press('chart-tool-zoom-in')
    await press('chart-tool-grid')
    expect(commands()).toEqual([])
    // no TV choice and no page ready: the label claims no state (0.1.1)
    expect(text('chart-tool-grid')).toBe('Grid lines')
    // a screen of its own, as Layout and Settings are: never dimmed, never passed by
    expect(screen.getByTestId('tool-watchlist').props.focusable).not.toBe(false)
    await press('tool-watchlist')
    expect(mockRouter.push).toHaveBeenCalledWith('/watchlist')
  })

  test("with no TV choice, Grid lines says no state while the chart loads, then what the page's panes show: never On over a web setup without lines (0.1.1, the owner's TV)", async () => {
    // on 0.1.0 the row read "Grid lines: On" while the chart loaded and "Off" once it was ready
    await setup()
    await open()
    expect(text('chart-tool-grid')).toBe('Grid lines')
    await load()
    expect((pushes(GRID_TOPICS.init) as GridInit[])[0]?.gridLines).toBeNull()
    expect(text('chart-tool-grid')).toBe('Grid lines')
    await ready({ ...READY, gridLines: false })
    expect(text('chart-tool-grid')).toBe('Grid lines: Off')
    expect(TOOL_COPY.gridLines(null)).toBe('Grid lines')
    // a page that does not say: the library's own lines, on
    await act(async () =>
      useGridStore.getState().fromEvent({ v: 1, kind: 'event', name: 'loaded' }),
    )
    expect(text('chart-tool-grid')).toBe('Grid lines')
    await act(async () =>
      useGridStore.getState().fromEvent({ v: 1, kind: 'event', name: 'ready', info: READY }),
    )
    expect(text('chart-tool-grid')).toBe('Grid lines: On')
  })

  test("the tools' D-pad path: Down from a bottom-row pane reaches Watchlist, Up returns to the same pane, nothing traps", async () => {
    // the module the toolbar reads the guide from (an import's namespace is a copy of its getters)
    const rn = require('react-native') as typeof import('react-native')
    const Guide = rn.TVFocusGuideView
    const seen: unknown[][] = []
    const spy = (p: ComponentProps<typeof Guide>) => {
      if (p.testID === 'chart-toolbar') seen.push([...(p.destinations ?? [])])
      return <Guide {...p} />
    }
    // react-native exports it through a getter; typed here as a plain value so the getter can be spied
    type Getter = { TVFocusGuideView: { component: typeof spy } }
    jest
      .spyOn(rn as unknown as Getter, 'TVFocusGuideView', 'get')
      .mockReturnValue(spy as unknown as Getter['TVFocusGuideView'])
    /** The guide's destinations by testID (each is the view a button's ref holds). */
    const named = () =>
      (seen.at(-1) ?? []).map((d) => String((d as { props?: { testID?: unknown } }).props?.testID))
    await readyOnFour('p0')
    await focusPane('p3')
    // the row is one guide across the chart's width: on the TV its destination is Watchlist, the
    // row's first and most used button (design 5.0: the most used first), whichever bottom-row
    // pane Down comes from, and the focus stays in its row
    expect(named()).toEqual(['tool-watchlist'])
    const row = screen.getByTestId('chart-toolbar')
    expect(row.props).toMatchObject({
      trapFocusDown: true,
      trapFocusLeft: true,
      trapFocusRight: true,
    })
    // Up leaves the row: a trap would keep the focus search inside it, past each tool's Up
    expect(row.props.trapFocusUp).toBeFalsy()
    expect(Object.assign({}, ...[row.props.style].flat(9))).toMatchObject({
      flexDirection: 'row',
      alignSelf: 'stretch',
    })
    await fireEvent(screen.getByTestId('chart-tool-zoom-in'), 'focus')
    await fireEvent(screen.getByTestId('chart-tool-zoom-in'), 'blur')
    await fireEvent(screen.getByTestId('chart-tool-reset'), 'focus')
    expect(hint()).toBe(HINT_COPY.toolbar)
    // Up: every tool names p3's overlay, which it came from, as its native Up, so the focus engine
    // takes it there; the remote leaves the overlays as they are
    expect(ROW.map(upOf)).toEqual(ROW.map(() => 'pane-overlay-p3'))
    const overlay = screen.getByTestId('pane-overlay-p3')
    await tv('up')
    expect(screen.getByTestId('pane-overlay-p3')).toBe(overlay)
    await fireEvent(screen.getByTestId('chart-tool-reset'), 'blur')
    await fireEvent(screen.getByTestId('pane-overlay-p3'), 'focus')
    expect(hint()).toBe(gridHint({ top: false, bottom: true }))
    // Back from the tools does the same
    await fireEvent(screen.getByTestId('chart-tool-grid'), 'focus')
    const again = screen.getByTestId('pane-overlay-p3')
    expect(await pressBack()).toBe(true)
    expect(screen.getByTestId('pane-overlay-p3')).not.toBe(again)
    expect(screen.getByTestId('pane-overlay-p3').props.hasTVPreferredFocus).toBe(true)
    // only Up and Back are the remote's here: the arrows along the row are the focus engine's
    const n = commands().length
    await fireEvent(screen.getByTestId('chart-tool-zoom-out'), 'focus')
    const kept = screen.getByTestId('pane-overlay-p3')
    await tv('left')
    await tv('right')
    await tv('down')
    expect(commands()).toHaveLength(n)
    expect(screen.getByTestId('pane-overlay-p3')).toBe(kept)
  })

  test("Grid lines: the label says what the chart shows; the TV's choice is posted for every pane and kept on this TV across a remount and a Sync", async () => {
    chartSync = fakeChartSync({ epoch: 1 })
    chartSync.answer = fakePrepared(GRID, 1)
    // the web's setup has none showing
    await readyOnFour('p0', { gridLines: false })
    expect(text('chart-tool-grid')).toBe('Grid lines: Off')
    await press('chart-tool-grid')
    expect(commands()).toEqual([{ op: 'gridLines', on: true }])
    expect(text('chart-tool-grid')).toBe('Grid lines: On')
    await press('chart-tool-grid')
    expect(commands()).toEqual([
      { op: 'gridLines', on: true },
      { op: 'gridLines', on: false },
    ])
    expect(text('chart-tool-grid')).toBe('Grid lines: Off')
    // kept for this signed-in profile on the TV, never sent to OpenAlgo
    const pid = seed?.profile.id as string
    expect(await seed?.platform.kv.get(`oa.${pid}.chartGridLines`)).toBe('false')
    expect(
      seed?.fake.fetch.calls.some((c) => JSON.stringify(c.body ?? null).includes('grid')),
    ).toBe(false)

    // Sync (an epoch the web's setup moved to): the new page is built with the TV's choice
    chartSync.answer = fakePrepared(GRID, 2)
    await act(async () => chartSync?.set({ epoch: 2 }))
    await settle()
    expect(mockDom.mounts).toBe(2)
    await load()
    expect((pushes(GRID_TOPICS.init) as GridInit[])[0]?.gridLines).toBe(false)
    await ready({ ...READY, panes: FOUR, gridLines: false })
    expect(text('chart-tool-grid')).toBe('Grid lines: Off')

    // the app opened again (a new app group over the same storage): read from the TV
    await view?.unmount()
    if (services) disposeServices(services)
    mockDom.host = null
    await act(async () => useGridStore.setState({ gridLines: null }))
    const s = seed as Seed
    services = createServices(s.profile, { ...s.platform, onSignedOut: () => {} })
    const started = services.lifecycle.coldStart()
    await pass(10)
    await started
    await open()
    await load()
    expect((pushes(GRID_TOPICS.init) as GridInit[])[0]?.gridLines).toBe(false)
    await ready({ ...READY, panes: FOUR })
    expect(text('chart-tool-grid')).toBe('Grid lines: Off')
  })

  test("Up from the chart tools in 1 x 1 returns to the pane: each tool names the pane's view as its Up (fix round 1)", async () => {
    // the chart's one pane, the active one, before any focus and after it
    await setup()
    await open()
    await load()
    await ready()
    await hostLaidOut()
    await event({
      name: 'layout',
      cells: [{ id: 'p0', x: 0, y: 0, w: 1728, h: 884 }],
      maximized: null,
      viewport: VIEWPORT,
    })
    expect(ROW.map(upOf)).toEqual(ROW.map(() => 'pane-overlay-p0'))
    await focusPane('p0')
    await fireEvent(screen.getByTestId('chart-tool-reset'), 'focus')
    expect(hint()).toBe('OK: apply · Left/Right: move · Up: back to the chart')
    expect(ROW.map(upOf)).toEqual(ROW.map(() => 'pane-overlay-p0'))
    expect(screen.getByTestId('chart-toolbar').props.trapFocusUp).toBeFalsy()
    // Back makes the overlay again: the tools name the new view
    const old = screen.getByTestId('chart-tool-reset').props.nextFocusUp
    expect(await pressBack()).toBe(true)
    expect(screen.getByTestId('chart-tool-reset').props.nextFocusUp).not.toBe(old)
    expect(ROW.map(upOf)).toEqual(ROW.map(() => 'pane-overlay-p0'))
  })

  test('Up from the chart tools in 2 x 2 returns to the pane it came from, even before the page has made it active (fix round 1)', async () => {
    await readyOnFour('p0')
    expect(ROW.map(upOf)).toEqual(ROW.map(() => 'pane-overlay-p0'))
    await focusPane('p3')
    expect(ROW.map(upOf)).toEqual(ROW.map(() => 'pane-overlay-p3'))
    await fireEvent(screen.getByTestId('pane-overlay-p2'), 'focus')
    await settle()
    expect(ROW.map(upOf)).toEqual(ROW.map(() => 'pane-overlay-p2'))
  })

  test('the tools and the top bar look pressable at rest: a rounded pill with a soft fill and edge; focused, the large ring (fix round 1)', async () => {
    await readyOnFour('p0')
    const look = (id: string) =>
      Object.assign({}, ...[screen.getByTestId(id).props.style].flat(9)) as Record<string, unknown>
    for (const id of [...ROW, 'top-layout', 'top-settings']) {
      expect([id, look(id)]).toEqual([
        id,
        expect.objectContaining({
          borderRadius: 999,
          backgroundColor: tokens.dark.secondary,
          borderWidth: 3,
          borderColor: tokens.dark.border,
        }),
      ])
    }
    for (const id of ['tool-watchlist', 'chart-tool-grid', 'top-settings']) {
      await fireEvent(screen.getByTestId(id), 'focus')
      expect(look(id)).toMatchObject({
        borderRadius: 999,
        backgroundColor: tokens.dark.secondary,
        borderColor: tokens.dark.primary,
      })
      await fireEvent(screen.getByTestId(id), 'blur')
    }
  })

  test("a late 'active' never pulls the focus back out of the tools or the top bar: an overlay's preferred flag is decided as it is made (fix round 1)", async () => {
    await readyOnFour('p0')
    // Down, Down quickly from p0: p2, then Zoom in, and only then the page's 'active: p2'
    await fireEvent(screen.getByTestId('pane-overlay-p2'), 'focus')
    await fireEvent(screen.getByTestId('pane-overlay-p2'), 'blur')
    await fireEvent(screen.getByTestId('chart-tool-zoom-in'), 'focus')
    // OK there acts on the pane the focus came from, not the page's last active one
    await press('chart-tool-zoom-in')
    expect(commands().slice(-2)).toEqual([
      { op: 'focus', pane: 'p2' },
      { op: 'zoom', pane: 'p2', dir: 1 },
    ])
    let before = preferredFlags()
    await event({ name: 'active', id: 'p2' })
    expect(noneTurnedOn(before, preferredFlags())).toEqual([])
    expect(hint()).toBe(HINT_COPY.toolbar)
    // Back before the page answers a move: the pane the focus came from, not the page's last
    await fireEvent(screen.getByTestId('chart-tool-zoom-in'), 'blur')
    await fireEvent(screen.getByTestId('pane-overlay-p3'), 'focus')
    await fireEvent(screen.getByTestId('pane-overlay-p3'), 'blur')
    await fireEvent(screen.getByTestId('chart-tool-grid'), 'focus')
    expect(await pressBack()).toBe(true)
    expect(preferredFlags()).toEqual({ p0: false, p1: false, p2: false, p3: true })
    await fireEvent(screen.getByTestId('pane-overlay-p3'), 'focus')
    before = preferredFlags()
    await event({ name: 'active', id: 'p3' })
    expect(preferredFlags()).toEqual(before)

    // Menu right after moving to a pane: Layout takes the focus, and the late answer leaves it there
    await fireEvent(screen.getByTestId('pane-overlay-p3'), 'blur')
    await fireEvent(screen.getByTestId('pane-overlay-p1'), 'focus')
    await settle()
    await tv('menu')
    await fireEvent(screen.getByTestId('pane-overlay-p1'), 'blur')
    await fireEvent(screen.getByTestId('top-layout'), 'focus')
    before = preferredFlags()
    await event({ name: 'active', id: 'p1' })
    expect(noneTurnedOn(before, preferredFlags())).toEqual([])
    expect(screen.getByTestId('top-layout').props.hasTVPreferredFocus).toBe(true)
    expect(hint()).toBe(HINT_COPY.topBarOpen)

    // Up, Up quickly from p2 to the top bar (through p0), and then the late answer
    await fireEvent(screen.getByTestId('top-layout'), 'blur')
    await fireEvent(screen.getByTestId('pane-overlay-p0'), 'focus')
    await fireEvent(screen.getByTestId('pane-overlay-p0'), 'blur')
    await fireEvent(screen.getByTestId('top-settings'), 'focus')
    before = preferredFlags()
    await event({ name: 'active', id: 'p0' })
    expect(noneTurnedOn(before, preferredFlags())).toEqual([])
    expect(hint()).toBe(HINT_COPY.topBarOpen)
  })

  /** The whole chart's overlay, which holds the first focus until the panes' overlays are made. */
  const coverPreferred = () =>
    screen.getByTestId('pane-overlay').props.hasTVPreferredFocus as boolean | undefined

  test("the page's own order (layout, then active, then ready): the chart's cover keeps the first focus until the active pane's overlay is made preferred, on an app open and on a Sync (fix round 2)", async () => {
    chartSync = fakeChartSync({ epoch: 1 })
    chartSync.answer = fakePrepared(GRID, 1)
    await setup()
    await open()
    await load()
    await hostLaidOut()
    expect(coverPreferred()).toBe(true)
    // The web's workspace lands during the init, long before ready: the page reports its cells,
    // then its active pane, as two bridge messages. Between them no pane is known to take the
    // focus, so the cover keeps it (gone now, on the TV the focus would fall to the first
    // focusable on screen, the top bar's Layout, and nothing would bring it back).
    await event({ name: 'layout', cells: CELLS, maximized: null, viewport: VIEWPORT })
    expect(coverPreferred()).toBe(true)
    expect(overlayIds()).toEqual([])
    await event({ name: 'active', id: 'p1' })
    expect(screen.queryByTestId('pane-overlay')).toBeNull()
    expect(preferredFlags()).toEqual({ p0: false, p1: true, p2: false, p3: false })
    // ready, then the cells as the painted page has them: the flags stay as they were made
    await ready({ ...READY, panes: FOUR, active: 'p1' })
    await event({ name: 'layout', cells: CELLS, maximized: null, viewport: VIEWPORT })
    expect(preferredFlags()).toEqual({ p0: false, p1: true, p2: false, p3: false })
    expect(ROW.map(upOf)).toEqual(ROW.map(() => 'pane-overlay-p1'))
    expect(hint()).toBe(gridHint({ top: true, bottom: false }))
    // Up to the top bar and Back: the overlays made again, the active pane's preferred
    await fireEvent(screen.getByTestId('top-settings'), 'focus')
    expect(await pressBack()).toBe(true)
    expect(preferredFlags()).toEqual({ p0: false, p1: true, p2: false, p3: false })

    // Sync now (an epoch change): a new page, the same order, and the web's active pane p3
    await fireEvent(screen.getByTestId('pane-overlay-p1'), 'focus')
    chartSync.answer = fakePrepared(GRID, 2)
    await act(async () => chartSync?.set({ epoch: 2 }))
    await settle()
    expect(mockDom.mounts).toBe(2)
    await load()
    expect(coverPreferred()).toBe(true)
    await event({ name: 'layout', cells: CELLS, maximized: null, viewport: VIEWPORT })
    expect(coverPreferred()).toBe(true)
    await event({ name: 'active', id: 'p3' })
    expect(preferredFlags()).toEqual({ p0: false, p1: false, p2: false, p3: true })
    await ready({ ...READY, panes: FOUR, active: 'p3' })
    expect(preferredFlags()).toEqual({ p0: false, p1: false, p2: false, p3: true })
  })

  test('cells reported before ready with no active pane yet (a resize): the cover keeps the focus until ready names the pane (fix round 2)', async () => {
    await setup()
    await open()
    await load()
    await hostLaidOut()
    await event({ name: 'layout', cells: CELLS, maximized: null, viewport: VIEWPORT })
    await event({ name: 'layout', cells: CELLS, maximized: null, viewport: VIEWPORT })
    expect(coverPreferred()).toBe(true)
    expect(overlayIds()).toEqual([])
    await ready({ ...READY, panes: FOUR, active: 'p2' })
    expect(screen.queryByTestId('pane-overlay')).toBeNull()
    expect(preferredFlags()).toEqual({ p0: false, p1: false, p2: true, p3: false })
  })

  test('a focus moved off the cover while the chart loads stays where it went: the overlays made then take none, and Back still returns to the pane (fix round 2)', async () => {
    await setup()
    await open()
    await load()
    await hostLaidOut()
    // Up from the cover to Settings while the chart loads
    await fireEvent(screen.getByTestId('pane-overlay'), 'blur')
    await fireEvent(screen.getByTestId('top-settings'), 'focus')
    await event({ name: 'layout', cells: CELLS, maximized: null, viewport: VIEWPORT })
    await event({ name: 'active', id: 'p1' })
    expect(preferredFlags()).toEqual({ p0: false, p1: false, p2: false, p3: false })
    await ready({ ...READY, panes: FOUR, active: 'p1' })
    expect(preferredFlags()).toEqual({ p0: false, p1: false, p2: false, p3: false })
    expect(hint()).toBe(HINT_COPY.topBarOpen)
    // Back from the top bar: the overlays made again, the active pane's takes the focus
    expect(await pressBack()).toBe(true)
    expect(preferredFlags()).toEqual({ p0: false, p1: true, p2: false, p3: false })
  })

  test('a focus that went off the cover and came back to it is handed to the active pane (fix round 2)', async () => {
    await setup()
    await open()
    await load()
    await hostLaidOut()
    // Up to Settings and Down again, all while the chart loads
    await fireEvent(screen.getByTestId('pane-overlay'), 'blur')
    await fireEvent(screen.getByTestId('top-settings'), 'focus')
    await fireEvent(screen.getByTestId('top-settings'), 'blur')
    await fireEvent(screen.getByTestId('pane-overlay'), 'focus')
    await event({ name: 'layout', cells: CELLS, maximized: null, viewport: VIEWPORT })
    await event({ name: 'active', id: 'p1' })
    expect(preferredFlags()).toEqual({ p0: false, p1: true, p2: false, p3: false })

    // The page loads again on its host (a new grid): Up to the top bar and Back while it loads.
    // Back makes the cover again, which takes the focus, so the overlays made after it take it.
    await load()
    expect(coverPreferred()).toBe(true)
    await fireEvent(screen.getByTestId('pane-overlay'), 'blur')
    await fireEvent(screen.getByTestId('top-layout'), 'focus')
    expect(await pressBack()).toBe(true)
    expect(coverPreferred()).toBe(true)
    await event({ name: 'layout', cells: CELLS, maximized: null, viewport: VIEWPORT })
    await event({ name: 'active', id: 'p2' })
    expect(preferredFlags()).toEqual({ p0: false, p1: false, p2: true, p3: false })
  })

  test('Reload in the pane notice takes the focus only when the screen is active, no menu is open and the focus is on a pane or nowhere', async () => {
    const FAILED = { ...PANE, status: 'error' as const, message: 'history request failed (502)' }
    const reloadPreferred = () =>
      screen.getByTestId('pane-notice-reload').props.hasTVPreferredFocus as boolean | undefined
    // the focus on a pane: Reload takes it
    await readyOnFour('p0')
    await focusPane('p0')
    await event({ name: 'pane', pane: FAILED })
    expect(reloadPreferred()).toBe(true)
    await event({ name: 'pane', pane: PANE })

    // the focus in the top bar: Reload leaves it there
    await fireEvent(screen.getByTestId('top-settings'), 'focus')
    await event({ name: 'pane', pane: FAILED })
    expect(reloadPreferred()).toBeFalsy()
    await event({ name: 'pane', pane: PANE })

    // the Layout menu open, the focus last on a pane: the same
    await focusPane('p0')
    await press('top-layout')
    await event({ name: 'pane', pane: FAILED })
    expect(reloadPreferred()).toBeFalsy()
    expect(await pressBack()).toBe(true)
    await event({ name: 'pane', pane: PANE })

    // inside a pane: the pane keeps it
    await focusPane('p0')
    await press('pane-overlay-p0')
    await event({ name: 'pane', pane: FAILED })
    expect(reloadPreferred()).toBeFalsy()
    expect(screen.getByTestId('pane-entered-p0').props.hasTVPreferredFocus).toBe(true)
    expect(await pressBack()).toBe(true)
    await event({ name: 'pane', pane: PANE })

    // Settings over the chart: nothing takes the focus under it
    await focusPane('p0')
    await setFocus(false)
    await event({ name: 'pane', pane: FAILED })
    expect(reloadPreferred()).toBeFalsy()
  })

  test('the focus on Reload is above the chart: Back returns it to the pane', async () => {
    await readyOnFour('p0')
    await focusPane('p0')
    await event({ name: 'pane', pane: { ...PANE, status: 'error', message: 'x' } })
    await fireEvent(screen.getByTestId('pane-notice-reload'), 'focus')
    const overlay = screen.getByTestId('pane-overlay-p0')
    expect(await pressBack()).toBe(true)
    expect(screen.getByTestId('pane-overlay-p0')).not.toBe(overlay)
    expect(screen.getByTestId('pane-overlay-p0').props.hasTVPreferredFocus).toBe(true)
  })

  // ── the top bar and the pane menu (task 9a; rulings M2-R14, M2-R16, M2-R18) ───────────────
  describe('the top bar and the pane menu (task 9a)', () => {
    const TOP = [
      'topbar-symbol',
      'topbar-interval',
      'topbar-charttype',
      'topbar-indicators',
      'top-layout',
      'top-settings',
    ]
    const VALUES = TOP.slice(0, 4)
    const look = (id: string) =>
      Object.assign({}, ...[screen.getByTestId(id).props.style].flat(9)) as Record<string, unknown>
    const topOrder = () =>
      screen.queryAllByTestId(/^top(bar)?-[a-z]+$/).map((n) => String(n.props.testID))
    const four = (i: number) => FOUR[i] as (typeof FOUR)[number]
    const reloadPreferred = () =>
      screen.getByTestId('pane-notice-reload').props.hasTVPreferredFocus as boolean | undefined
    /** The screen's rows, top to bottom: what shares its height with the chart. */
    const parts = () =>
      screen
        .getByTestId('screen')
        .children.map((c) => (c as { props: { testID?: string } }).props.testID)
    const CHART_PARTS = ['chart-top-bar', 'chart-area', 'chart-toolbar', 'chart-hint']
    /** The focus lands on a view, as the TV reports it once a preferred view is made. */
    const arrive = async (id: string) => {
      await fireEvent(screen.getByTestId(id), 'focus')
      await settle()
    }
    /** The testID of the nearest native view above a view. */
    const hostParentId = (id: string) => {
      let p = screen.getByTestId(id).parent
      while (p !== null && typeof p.type !== 'string') p = p.parent
      return p?.props.testID as string | undefined
    }

    test("the top bar is the active pane's symbol, interval and chart type, then Indicators, Layout and Settings; each follows the active pane", async () => {
      chartSync = fakeChartSync({ epoch: 1, status: { kind: 'synced', asOf: null } })
      await readyOnFour('p0')
      expect(topOrder()).toEqual(TOP)
      expect(TOP.map(text)).toEqual(['NIFTY', '5m', 'Candles', 'Indicators', 'Layout', 'Settings'])
      // the chart sync note is gone from the top bar, and nothing is under it while all is well
      expect(screen.queryByTestId('chart-sync-line')).toBeNull()
      expect(textOf(screen.getByTestId('chart-top-bar'))).not.toContain('OpenAlgo web')
      // the active pane, as the focus moves, before the page says so
      await fireEvent(screen.getByTestId('pane-overlay-p1'), 'focus')
      await settle()
      expect(VALUES.slice(0, 3).map(text)).toEqual(['INFY', '5m', 'Candles'])
      await event({ name: 'active', id: 'p1' })
      await event({ name: 'pane', pane: { ...four(1), interval: '15m', chartType: 'line' } })
      expect(VALUES.slice(0, 3).map(text)).toEqual(['INFY', '15m', 'Line'])
      // a future names its underlying, FUT and its expiry (task 9b, C1)
      await event({
        name: 'pane',
        pane: { ...four(1), symbol: 'NIFTY29DEC26FUT', exchange: 'NFO' },
      })
      expect(text('topbar-symbol')).toBe('NIFTY FUT 29 Dec')
      await event({
        name: 'pane',
        pane: { ...four(1), symbol: 'BANKNIFTY29DEC26FUT', exchange: 'NFO' },
      })
      // task 9b (C1): the underlying and FUT, then the expiry, never cut off at the end
      expect(text('topbar-symbol')).toBe('BANKNIFTY FUT 29 Dec')
      // the same pills as the chart tools, with the large ring when focused
      for (const id of VALUES) {
        expect([id, look(id)]).toEqual([
          id,
          expect.objectContaining({
            borderRadius: 999,
            backgroundColor: tokens.dark.secondary,
            borderWidth: 3,
            borderColor: tokens.dark.border,
          }),
        ])
      }
      await fireEvent(screen.getByTestId('topbar-interval'), 'focus')
      expect(look('topbar-interval')).toMatchObject({ borderColor: tokens.dark.primary })
      expect(hint()).toBe(HINT_COPY.topBar)
      expect(HINT_COPY.topBar).toBe('OK: change · Left/Right: move · Down: chart')
    })

    test('while the page loads or has failed the value buttons and the chart tools look disabled and are skipped by focus', async () => {
      await setup()
      await open()
      await load()
      const off = (id: string) => [id, screen.getByTestId(id).props.focusable === false]
      for (const id of [...VALUES, ...TOOLS]) {
        expect(off(id)).toEqual([id, true])
        expect([id, look(id).opacity]).toEqual([id, expect.any(Number)])
        expect(look(id).opacity as number).toBeLessThan(1)
      }
      // what each one is, in plain words, until the chart says
      expect(VALUES.map(text)).toEqual(['Symbol', 'Interval', 'Chart type', 'Indicators'])
      // Layout and Settings work while the chart loads, and so does Watchlist (Milestone 3, task 5)
      for (const id of ['top-layout', 'top-settings', 'tool-watchlist']) {
        expect(off(id)).toEqual([id, false])
      }
      await press('topbar-interval')
      expect(screen.queryByTestId('pane-menu')).toBeNull()
      await ready()
      for (const id of [...VALUES, ...TOOLS]) {
        expect(off(id)).toEqual([id, false])
        expect([id, look(id).opacity ?? 1]).toEqual([id, 1])
      }
      // a page that cannot be shown (its renderer lost twice in a minute, task 10): the value
      // buttons are dimmed and skipped again
      const rebuilt = expectLog(
        'warn',
        /\[chart\] the chart was closed to free memory: built again$/,
      )
      await act(async () => host().onGone())
      await pass(20)
      expect(rebuilt).toHaveLength(1)
      await load()
      await ready()
      await act(async () => host().onGone())
      await pass(20)
      expect(screen.getByTestId('chart-failed')).toBeTruthy()
      for (const id of VALUES) expect(off(id)).toEqual([id, true])
    })

    test("OK on the symbol goes to the search for the active pane; Interval, Chart type and Indicators open the pane menu's panels for it, and Back gives the focus back to the button", async () => {
      await readyOnFour('p0')
      await focusPane('p2')
      await press('topbar-symbol')
      expect(mockRouter.push).toHaveBeenCalledWith('/search?pane=p2')
      expect(screen.queryByTestId('pane-menu')).toBeNull()

      await press('topbar-interval')
      expect(screen.getByTestId('pane-menu')).toBeTruthy()
      expect(screen.queryByTestId('pane-menu-symbol')).toBeNull()
      expect(screen.getByTestId('pane-menu-interval-5m').props.hasTVPreferredFocus).toBe(true)
      expect(hint()).toBe(HINT_COPY.submenu)
      const button = screen.getByTestId('topbar-interval')
      expect(await pressBack()).toBe(true)
      // the button is made again, preferred, with the menu still there (fix round 1); the menu
      // goes once the button reports the focus, as it does on the TV
      expect(screen.getByTestId('topbar-interval')).not.toBe(button)
      expect(screen.getByTestId('topbar-interval').props.hasTVPreferredFocus).toBe(true)
      await arrive('topbar-interval')
      expect(screen.queryByTestId('pane-menu')).toBeNull()
      expect(hint()).toBe(HINT_COPY.topBar)

      await press('topbar-charttype')
      await press('pane-menu-charttype-line')
      expect(commands().at(-1)).toEqual({ op: 'chartType', pane: 'p2', chartType: 'line' })
      expect(screen.getByTestId('topbar-charttype').props.hasTVPreferredFocus).toBe(true)
      await arrive('topbar-charttype')
      expect(screen.queryByTestId('pane-menu')).toBeNull()

      await press('topbar-indicators')
      expect(screen.getByTestId('pane-menu-add').props.hasTVPreferredFocus).toBe(true)
      expect(await pressBack()).toBe(true)
      expect(screen.getByTestId('topbar-indicators').props.hasTVPreferredFocus).toBe(true)
      await arrive('topbar-indicators')
      expect(screen.queryByTestId('pane-menu')).toBeNull()
    })

    test('OK inside a pane opens the pane menu, and so does Menu; the remote moves the menu, not the chart; Back closes it and the focus is back inside the pane', async () => {
      await readyOnFour('p0')
      await focusPane('p1')
      await press('pane-overlay-p1')
      await press('pane-entered-p1')
      expect(screen.getByTestId('pane-menu')).toBeTruthy()
      expect(screen.getByTestId('pane-menu-symbol').props.hasTVPreferredFocus).toBe(true)
      expect(hint()).toBe(HINT_COPY.menu)
      // the arrows and the shortcuts are the menu's while it is open
      const n = commands().length
      for (const key of ['left', 'right', 'up', 'down', 'menu', 'playPause']) await tv(key)
      expect(commands()).toHaveLength(n)
      const inside = screen.getByTestId('pane-entered-p1')
      expect(await pressBack()).toBe(true)
      // one step back: inside the pane again, which takes the focus back
      expect(screen.getByTestId('pane-entered-p1')).not.toBe(inside)
      expect(screen.getByTestId('pane-entered-p1').props.hasTVPreferredFocus).toBe(true)
      await arrive('pane-entered-p1')
      expect(screen.queryByTestId('pane-menu')).toBeNull()
      expect(hint()).toBe(PANE_HINT)
      await tv('menu')
      expect(screen.getByTestId('pane-menu')).toBeTruthy()
      await press('pane-menu-reset')
      expect(commands().at(-1)).toEqual({ op: 'fit', pane: 'p1' })
      expect(screen.getByTestId('pane-entered-p1').props.hasTVPreferredFocus).toBe(true)
      await arrive('pane-entered-p1')
      expect(screen.queryByTestId('pane-menu')).toBeNull()
      // the arrows are the pane's again
      await tv('left')
      expect(commands().at(-1)).toEqual({ op: 'pan', pane: 'p1', dir: -1 })
      expect(await pressBack()).toBe(true)
      expect(screen.queryByTestId('pane-entered-p1')).toBeNull()
    })

    test('under the top bar, only when it applies: an empty web setup says to open the chart there; one that could not be fetched says so with Sync now; the pane notice wins', async () => {
      chartSync = fakeChartSync({ epoch: 1, status: { kind: 'synced', asOf: null } })
      const syncNow = jest.fn(() => Promise.resolve())
      chartSync.syncNow = syncNow
      await setup()
      await open()
      expect(screen.queryByTestId('chart-sync-line')).toBeNull()
      const sync = chartSync
      // as the pane notice, only over a chart that is shown (fix round 2)
      await act(async () => sync.set({ status: { kind: 'empty' } }))
      expect(screen.queryByTestId('chart-sync-line')).toBeNull()
      await load()
      await ready()
      expect(text('chart-sync-text')).toBe(
        'Open the chart on OpenAlgo web once to bring its setup here',
      )
      expect(screen.queryByTestId('chart-sync-now')).toBeNull()
      // over the chart's top edge, in the pane notice's place: nothing between the top bar and
      // the chart, which keeps its size (fix round 1)
      expect(parts()).toEqual(CHART_PARTS)
      expect(hostParentId('chart-sync-line')).toBe('chart-area')
      // the first read of this run still out on a TV that never fetched: nothing has failed yet
      await act(async () => sync.set({ status: { kind: 'waiting', failed: false } }))
      expect(screen.queryByTestId('chart-sync-line')).toBeNull()
      // it gave no answer: the setup comes when OpenAlgo can be reached, with Sync now
      await act(async () => sync.set({ status: { kind: 'waiting', failed: true } }))
      expect(text('chart-sync-text')).toBe(
        'Chart setup from OpenAlgo web will appear when OpenAlgo can be reached',
      )
      await press('chart-sync-now')
      expect(syncNow).toHaveBeenCalledTimes(1)
      await act(async () => sync.set({ status: { kind: 'synced', asOf: T0 - 3_600_000 } }))
      expect(text('chart-sync-text')).toBe(
        'Chart setup comes from OpenAlgo web, as fetched on 1 Dec at 8:30 am',
      )
      expect(screen.getByTestId('chart-sync-now')).toBeTruthy()
      await act(async () => sync.set({ status: { kind: 'changed' } }))
      expect(text('chart-sync-text')).toBe(
        'Chart setup changed on OpenAlgo web. Select Sync now to see it.',
      )
      await fireEvent(screen.getByTestId('chart-sync-now'), 'focus')
      expect(hint()).toBe(HINT_COPY.syncNow)
      expect(HINT_COPY.syncNow).toBe('OK: sync now · Up: top bar · Down: chart')
      // a pane's problem: its notice, and no second line
      await load()
      await ready({ ...READY, panes: [{ ...PANE, status: 'error', message: 'x' }] })
      expect(screen.getByTestId('pane-notice')).toBeTruthy()
      expect(screen.queryByTestId('chart-sync-line')).toBeNull()
      await event({ name: 'pane', pane: PANE })
      expect(screen.getByTestId('chart-sync-line')).toBeTruthy()
      // a sentence that Sync now cannot help has no button
      for (const status of [
        { kind: 'no_scope' as const, message: null },
        { kind: 'update_app' as const },
      ]) {
        await act(async () => sync.set({ status }))
        expect(screen.getByTestId('chart-sync-text')).toBeTruthy()
        expect(screen.queryByTestId('chart-sync-now')).toBeNull()
      }
      await act(async () => sync.set({ status: { kind: 'off' } }))
      expect(screen.queryByTestId('chart-sync-line')).toBeNull()
    })

    // ── task 9a fix round 1 ──────────────────────────────────────────────────────────────────
    /** A cell's top edge in the chart area, in dp. */
    const topOf = (id: string) => look(id).top as number

    test("the line sits over the chart's top edge in the pane notice's place: the chart keeps its size as the line and the notice come and go, and the pane overlays start under either (fix round 1, finding 1)", async () => {
      chartSync = fakeChartSync({ epoch: 1, status: { kind: 'synced', asOf: null } })
      await readyOnFour('p0')
      const sync = chartSync
      expect(parts()).toEqual(CHART_PARTS)
      expect(['p0', 'p1', 'p2'].map((id) => topOf(`pane-overlay-${id}`))).toEqual([0, 0, 222])
      await act(async () => sync.set({ status: { kind: 'empty' } }))
      // nothing new between the top bar and the chart: the WebView is not resized
      expect(parts()).toEqual(CHART_PARTS)
      expect(hostParentId('chart-sync-line')).toBe('chart-area')
      expect(look('chart-sync-line')).toMatchObject({
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height: PANE_NOTICE_HEIGHT,
      })
      // the top row's overlays start under it (Down from the line reaches a pane), the rest stay
      expect(['p0', 'p1', 'p2'].map((id) => topOf(`pane-overlay-${id}`))).toEqual([
        PANE_NOTICE_HEIGHT,
        PANE_NOTICE_HEIGHT,
        222,
      ])
      // a pane's problem: its notice takes the same place, and nothing moves
      await event({ name: 'pane', pane: { ...four(0), status: 'error', message: 'x' } })
      expect(screen.queryByTestId('chart-sync-line')).toBeNull()
      expect(screen.getByTestId('pane-notice')).toBeTruthy()
      expect(parts()).toEqual(CHART_PARTS)
      expect(topOf('pane-overlay-p0')).toBe(PANE_NOTICE_HEIGHT)
      await event({ name: 'pane', pane: four(0) })
      expect(screen.getByTestId('chart-sync-line')).toBeTruthy()
      expect(parts()).toEqual(CHART_PARTS)
      // all is well again: no line, and the overlays cover their cells
      await act(async () => sync.set({ status: { kind: 'synced', asOf: null } }))
      expect(screen.queryByTestId('chart-sync-line')).toBeNull()
      expect(topOf('pane-overlay-p0')).toBe(0)
    })

    test('a TV that synced before, opened while its first read is still out: nothing over the chart; a read that gives no answer says when the copy was fetched, with Sync now (fix round 1, finding 1)', async () => {
      await setup()
      const { sync, reads } = await silentChartSync({ stored: true })
      const applied = expectLog('info', /\[chartsync\] applied revision 42 at epoch 2$/)
      const gaveUp = expectLog('info', /\[http\] chartsync\.state timeout \d+ms$/)
      try {
        sync.open('cold')
        view = await render(tree(sync))
        await pass(10)
        expect(reads).toHaveLength(1)
        expect(sync.getState().status).toEqual({ kind: 'synced', asOf: null })
        // nothing has failed: nothing is said
        expect(screen.queryByTestId('chart-sync-line')).toBeNull()
        // the open applies the copy at 3 s, the read still out, and the chart is built over it
        await pass(OPEN_WAIT_MS)
        expect(applied).toHaveLength(1)
        await load()
        await ready()
        expect(reads).toHaveLength(1)
        expect(screen.queryByTestId('chart-sync-line')).toBeNull()
        // 15 s of silence: the read is given up; the copy is the one fetched an hour ago
        await pass(FETCH_IDLE_MS)
        expect(gaveUp).toHaveLength(1)
        expect(text('chart-sync-text')).toBe(
          'Chart setup comes from OpenAlgo web, as fetched on 1 Dec at 8:30 am',
        )
        expect(screen.getByTestId('chart-sync-now')).toBeTruthy()
      } finally {
        sync.dispose()
      }
    })

    // ── task 9a fix round 2 ──────────────────────────────────────────────────────────────────
    test('a TV that never fetched (the first open after sign-in), opened while its first read is still out: nothing over the chart; a read that gives no answer says the setup comes when OpenAlgo can be reached, with Sync now (task 9a fix round 2)', async () => {
      await setup()
      const { sync, reads } = await silentChartSync({ stored: false })
      const gaveUp = expectLog('info', /\[http\] chartsync\.state timeout \d+ms$/)
      try {
        sync.open('cold')
        view = await render(tree(sync))
        await pass(10)
        expect(reads).toHaveLength(1)
        // nothing has failed: nothing is said, and Sync now is nowhere to be reached
        expect(screen.queryByTestId('chart-sync-line')).toBeNull()
        expect(screen.queryByTestId('chart-sync-now')).toBeNull()
        // at 3 s the open has nothing to apply: the chart opens on its fallback, the read still out
        await pass(OPEN_WAIT_MS)
        await load()
        await ready()
        expect(reads).toHaveLength(1)
        expect(sync.getState().status).toEqual({ kind: 'waiting', failed: false })
        expect(screen.queryByTestId('chart-sync-line')).toBeNull()
        // 15 s of silence: the read is given up, and the server was not reached
        await pass(FETCH_IDLE_MS)
        expect(gaveUp).toHaveLength(1)
        expect(sync.getState().status).toEqual({ kind: 'waiting', failed: true })
        expect(text('chart-sync-text')).toBe(
          'Chart setup from OpenAlgo web will appear when OpenAlgo can be reached',
        )
        expect(screen.getByTestId('chart-sync-now')).toBeTruthy()
      } finally {
        sync.dispose()
      }
    })

    test('the line waits for the chart, as the pane notice does: never over the loading cover or a chart that cannot be shown, where its Sync now would come between them and the top bar their hints name (task 9a fix round 2)', async () => {
      chartSync = fakeChartSync({ epoch: 1, status: { kind: 'waiting', failed: true } })
      chartSync.answer = fakePrepared(GRID, 1)
      await setup()
      await open()
      // loading: the cover has the whole chart area, and nothing lies over its top edge
      expect(screen.getByTestId('chart-loading')).toBeTruthy()
      expect(screen.queryByTestId('chart-sync-line')).toBeNull()
      expect(look('pane-overlay').top).toBe(0)
      await load()
      await ready()
      // the chart is shown: the line, with Sync now
      expect(text('chart-sync-text')).toBe(
        'Chart setup from OpenAlgo web will appear when OpenAlgo can be reached',
      )
      expect(screen.getByTestId('chart-sync-now')).toBeTruthy()
      await fireEvent(screen.getByTestId('chart-sync-now'), 'focus')
      expect(hint()).toBe(HINT_COPY.syncNow)
      // a new setup from the web while Sync now has the focus: the chart is built again, and the
      // line waits for it; the cover takes the focus it had, and its hint is the cover's
      const sync = chartSync
      await act(async () => sync.set({ epoch: 2 }))
      await settle()
      expect(mockDom.mounts).toBe(2)
      expect(screen.getByTestId('chart-loading')).toBeTruthy()
      expect(screen.queryByTestId('chart-sync-line')).toBeNull()
      expect(look('pane-overlay').top).toBe(0)
      expect(screen.getByTestId('pane-overlay').props.hasTVPreferredFocus).toBe(true)
      await fireEvent(screen.getByTestId('pane-overlay'), 'focus')
      expect(hint()).toBe(HINT_COPY.cover)
      // a page never ready: its message and Reload, and no line over them
      const timedOut = expectLog('warn', /\[chart\] the chart was not ready in 45 s$/)
      await pass(GRID_READY_TIMEOUT_MS)
      expect(timedOut).toHaveLength(1)
      expect(screen.getByTestId('chart-failed')).toBeTruthy()
      expect(screen.queryByTestId('chart-sync-line')).toBeNull()
      expect(screen.queryByTestId('chart-sync-now')).toBeNull()
    })

    test("a top bar panel closed, then the chart built again (a new setup from the web): the top bar's button never turns preferred again, and the active pane's overlay takes the focus (fix round 1, findings 2 and 4)", async () => {
      chartSync = fakeChartSync({ epoch: 1 })
      await readyOnFour('p0')
      await focusPane('p0')
      await press('topbar-interval')
      expect(await pressBack()).toBe(true)
      // the button is made again, preferred, and takes the focus back
      const flag = () => screen.getByTestId('topbar-interval').props.hasTVPreferredFocus === true
      expect(flag()).toBe(true)
      await fireEvent(screen.getByTestId('topbar-interval'), 'focus')
      expect(screen.queryByTestId('pane-menu')).toBeNull()
      const flags = [flag()]
      // OpenAlgo web saved a new setup: the chart is built again, in the page's own order
      await act(async () => chartSync?.set({ epoch: 2 }))
      await settle()
      expect(mockDom.mounts).toBe(2)
      flags.push(flag())
      await load()
      await event({ name: 'layout', cells: CELLS, maximized: null, viewport: VIEWPORT })
      flags.push(flag())
      await event({ name: 'active', id: 'p0' })
      flags.push(flag())
      await ready({ ...READY, panes: FOUR, active: 'p0' })
      flags.push(flag())
      // On the TV a flag that turns from false to true is a requestFocus: it would pull the focus
      // out of the pane the cover handed it to. It never turns on again.
      expect(flags.filter((on, i) => i > 0 && on && flags[i - 1] === false)).toEqual([])
      expect(preferredFlags()).toEqual({ p0: true, p1: false, p2: false, p3: false })
    })

    test('a pane menu opened inside a pane keeps the remote inside the pane while its panels change: a focus Android gives the top bar for a moment takes nothing (fix round 1, finding 3)', async () => {
      await readyOnFour('p0')
      await focusPane('p1')
      await press('pane-overlay-p1')
      await fireEvent(screen.getByTestId('pane-entered-p1'), 'focus')
      await press('pane-entered-p1')
      await fireEvent(screen.getByTestId('pane-entered-p1'), 'blur')
      await press('pane-menu-interval')
      // On the TV the new panel takes the focused row away, and Android gives the focus to the
      // first focusable on screen for a moment, until the panel's own row takes it.
      await fireEvent(screen.getByTestId('topbar-symbol'), 'focus')
      await fireEvent(screen.getByTestId('topbar-symbol'), 'blur')
      await fireEvent(screen.getByTestId('pane-menu-interval-5m'), 'focus')
      // the remote is still inside p1: its view stays, and no pane overlay is made to take the
      // focus out of the menu
      expect(screen.getByTestId('pane-entered-p1')).toBeTruthy()
      expect(overlayIds()).toEqual([])
      expect(screen.getByTestId('pane-menu')).toBeTruthy()
      expect(hint()).toBe(HINT_COPY.submenu)
      // Back, Back: the menu, then inside p1 again
      expect(await pressBack()).toBe(true)
      expect(screen.getByTestId('pane-menu-interval').props.hasTVPreferredFocus).toBe(true)
      expect(await pressBack()).toBe(true)
      await fireEvent(screen.getByTestId('pane-entered-p1'), 'focus')
      await settle()
      expect(screen.queryByTestId('pane-menu')).toBeNull()
      expect(hint()).toBe(PANE_HINT)
      await tv('left')
      expect(commands().at(-1)).toEqual({ op: 'pan', pane: 'p1', dir: -1 })
    })

    test('closing a pane menu opened inside a pane gives the focus to the pane before the menu goes, so one Back is one step: inside the pane, never the grid (fix round 1, finding 3)', async () => {
      await readyOnFour('p0')
      await focusPane('p1')
      await press('pane-overlay-p1')
      await press('pane-entered-p1')
      const inside = screen.getByTestId('pane-entered-p1')
      expect(await pressBack()).toBe(true)
      // First the pane's view is made again, preferred, with the menu still on screen: on the TV
      // the focus moves from the menu's row into the pane, and no focused view is taken away
      // (Android would give the focus to the top bar's symbol).
      expect(screen.getByTestId('pane-entered-p1')).not.toBe(inside)
      expect(screen.getByTestId('pane-entered-p1').props.hasTVPreferredFocus).toBe(true)
      expect(screen.getByTestId('pane-menu')).toBeTruthy()
      // the pane has the focus: then the menu goes
      await fireEvent(screen.getByTestId('pane-entered-p1'), 'focus')
      await settle()
      expect(screen.queryByTestId('pane-menu')).toBeNull()
      expect(screen.getByTestId('pane-entered-p1')).toBeTruthy()
      expect(hint()).toBe(PANE_HINT)
      await tv('left')
      expect(commands().at(-1)).toEqual({ op: 'pan', pane: 'p1', dir: -1 })
      // A pick (Reset view) closes it the same way; a pane focus that never comes does not keep
      // the menu: it goes soon after anyway.
      await tv('menu')
      await press('pane-menu-reset')
      expect(commands().at(-1)).toEqual({ op: 'fit', pane: 'p1' })
      expect(screen.getByTestId('pane-entered-p1').props.hasTVPreferredFocus).toBe(true)
      await pass(MENU_CLOSE_WAIT_MS)
      expect(screen.queryByTestId('pane-menu')).toBeNull()
      expect(screen.getByTestId('pane-entered-p1')).toBeTruthy()
      // A quick Back while a menu closes after a pick in a panel: the closing menu takes no step
      // back (its first panel's row would take the focus back into it), and the app stays.
      await tv('menu')
      await press('pane-menu-interval')
      await press('pane-menu-interval-1h')
      expect(commands().at(-1)).toEqual({ op: 'interval', pane: 'p1', interval: '1h' })
      expect(await pressBack()).toBe(true)
      expect(screen.queryByTestId('pane-menu-symbol')).toBeNull()
      // OK in the pane before the menu has gone opens it again, afresh, at its seven items
      await press('pane-entered-p1')
      expect(screen.getByTestId('pane-menu-symbol').props.hasTVPreferredFocus).toBe(true)
      expect(hint()).toBe(HINT_COPY.menu)
      expect(await pressBack()).toBe(true)
      await arrive('pane-entered-p1')
      expect(screen.queryByTestId('pane-menu')).toBeNull()
      // one Back leaves the pane, one step
      expect(await pressBack()).toBe(true)
      expect(screen.queryByTestId('pane-entered-p1')).toBeNull()
      expect(overlayIds()).toEqual([
        'pane-overlay-p0',
        'pane-overlay-p1',
        'pane-overlay-p2',
        'pane-overlay-p3',
      ])
    })

    test('the hint line says what the keys do where the focus is: the loading cover, a top-row and a bottom-row pane, a maximized pane, Reload', async () => {
      await setup()
      await open()
      await load()
      await hostLaidOut()
      await fireEvent(screen.getByTestId('pane-overlay'), 'focus')
      expect(hint()).toBe(HINT_COPY.cover)
      expect(HINT_COPY.cover).toBe('The chart is loading · Up: top bar')
      await fireEvent(screen.getByTestId('pane-overlay'), 'blur')
      await fireEvent(screen.getByTestId('top-settings'), 'focus')
      expect(hint()).toBe(HINT_COPY.topBarOpen)
      // back on the cover: the remote knows it (task 8 left it in the top bar)
      await fireEvent(screen.getByTestId('top-settings'), 'blur')
      await fireEvent(screen.getByTestId('pane-overlay'), 'focus')
      expect(hint()).toBe(HINT_COPY.cover)
      expect(await pressBack()).toBe(false)
      await ready({ ...READY, panes: FOUR, active: 'p0' })
      await event({ name: 'layout', cells: CELLS, maximized: null, viewport: VIEWPORT })
      await focusPane('p0')
      expect(hint()).toBe('OK: open chart · Down: move · Up: top bar')
      await focusPane('p3')
      expect(hint()).toBe('OK: open chart · Down: watchlist and tools · Up: move')
      expect(gridHint({ top: false, bottom: false })).toBe('OK: open chart · Up/Down: move')
      await tv('playPause')
      await event({
        name: 'layout',
        cells: [{ id: 'p3', x: 0, y: 0, w: 1728, h: 884 }],
        maximized: 'p3',
        viewport: VIEWPORT,
      })
      // the maximized pane names Back, which brings the other panes back (task 9d)
      expect(hint()).toBe(gridHint({ top: true, bottom: true, full: true }))
      await event({ name: 'pane', pane: { ...four(3), status: 'error', message: 'x' } })
      await fireEvent(screen.getByTestId('pane-notice-reload'), 'focus')
      expect(hint()).toBe(HINT_COPY.reload)
      expect(HINT_COPY.reload).toBe('OK: reload · Up: top bar · Down: chart')
    })

    test('a page that cannot be shown: the hint is true on Reload and in the top bar, and Back from the top bar returns to Reload', async () => {
      await setup()
      await open()
      await load()
      const timedOut = expectLog('warn', /\[chart\] the chart was not ready in 45 s$/)
      await pass(GRID_READY_TIMEOUT_MS)
      expect(timedOut).toHaveLength(1)
      await fireEvent(screen.getByTestId('chart-reload'), 'focus')
      expect(hint()).toBe(HINT_COPY.failed)
      expect(HINT_COPY.failed).toBe('OK: reload · Up: top bar')
      await fireEvent(screen.getByTestId('chart-reload'), 'blur')
      await fireEvent(screen.getByTestId('top-settings'), 'focus')
      expect(hint()).toBe(HINT_COPY.topBarFailed)
      expect(HINT_COPY.topBarFailed).toBe('OK: open · Left/Right: move · Down: reload')
      const reload = screen.getByTestId('chart-reload')
      expect(await pressBack()).toBe(true)
      expect(screen.getByTestId('chart-reload')).not.toBe(reload)
      expect(screen.getByTestId('chart-reload').props.hasTVPreferredFocus).toBe(true)
      await fireEvent(screen.getByTestId('chart-reload'), 'focus')
      // from Reload, Back is the app's: out of the app, as from the chart
      expect(await pressBack()).toBe(false)
    })

    test('Reload never takes the focus because the remote moved onto a pane already in error; a problem that comes on the focused pane does', async () => {
      const FAILED = { ...four(1), status: 'error' as const, message: 'x' }
      await readyOnFour('p0', { panes: [four(0), FAILED, four(2), four(3)] as never })
      await focusPane('p0')
      expect(screen.queryByTestId('pane-notice')).toBeNull()
      await focusPane('p1')
      expect(screen.getByTestId('pane-notice')).toBeTruthy()
      expect(reloadPreferred()).toBeFalsy()
      await focusPane('p2')
      expect(screen.queryByTestId('pane-notice')).toBeNull()
      await event({ name: 'pane', pane: { ...four(2), status: 'error', message: 'y' } })
      expect(reloadPreferred()).toBe(true)
    })

    test('an entered pane looks different from a focused one: a thicker ring in the accent colour', async () => {
      await readyOnFour('p0')
      await focusPane('p1')
      expect(look('pane-overlay-p1')).toMatchObject({
        borderWidth: 3,
        borderColor: tokens.dark.primary,
      })
      await press('pane-overlay-p1')
      await fireEvent(screen.getByTestId('pane-entered-p1'), 'focus')
      const entered = look('pane-entered-p1')
      expect(entered.borderWidth as number).toBeGreaterThanOrEqual(6)
      expect(entered.borderColor).toBe(buildTheme('dark').entered)
      expect(entered.borderColor).not.toBe(tokens.dark.primary)
      expect(entered.transform).toEqual([{ scale: 1 }])
    })
  })

  describe('the symbol search (task 9b)', () => {
    const look = (id: string) =>
      Object.assign({}, ...[screen.getByTestId(id).props.style].flat(9)) as Record<string, unknown>
    const four = (i: number) => FOUR[i] as (typeof FOUR)[number]
    const arrive = async (id: string) => {
      await fireEvent(screen.getByTestId(id), 'focus')
      await settle()
    }
    const RELIANCE = { exchange: 'NSE', symbol: 'RELIANCE' }
    /** The search over the chart, which picks `inst` for `pane` (or nothing) and goes back. */
    async function searched(pick: { inst: typeof RELIANCE; pane: string | null } | null) {
      await setFocus(false)
      if (pick !== null) {
        await act(async () => useGridStore.getState().setPick(pick.inst, pick.pane))
      }
      await setFocus(true)
    }

    test('a pick in a grid of four posts symbol for the pane and keeps the grid as it was, the focus back on that pane: no maximize (ruling M2-R22)', async () => {
      chartSync = fakeChartSync({ epoch: 1 })
      await readyOnFour('p0')
      await focusPane('p2')
      await press('topbar-symbol')
      expect(mockRouter.push).toHaveBeenLastCalledWith('/search?pane=p2')
      const n = commands().length
      const asked = mockAsks.length
      const overlay = screen.getByTestId('pane-overlay-p2')
      await searched({ inst: RELIANCE, pane: 'p2' })
      expect(commands().slice(n)).toEqual([{ op: 'symbol', pane: 'p2', inst: RELIANCE }])
      expect(useGridStore.getState().pick).toBeNull()
      // the TV's change once the page shows it
      expect(chartSync.tvChanges).toBe(0)
      await event({ name: 'pane', pane: { ...four(2), ...RELIANCE, status: 'loading' } })
      expect(chartSync.tvChanges).toBe(1)
      // the four overlays stay, and the focus is asked for that pane's, as it is (task 9b: never
      // made again), in the grid, never nowhere; not the top bar's symbol it left from
      expect(overlayIds()).toEqual([
        'pane-overlay-p0',
        'pane-overlay-p1',
        'pane-overlay-p2',
        'pane-overlay-p3',
      ])
      expect(screen.getByTestId('pane-overlay-p2')).toBe(overlay)
      expect(new Set(mockAsks.slice(asked))).toEqual(new Set(['pane-overlay-p2']))
      await arrive('pane-overlay-p2')
      expect(hint()).toBe(gridHint({ top: false, bottom: true }))
      // Back in the grid with nothing maximized is the app's: no restore to ask for
      expect(await pressBack()).toBe(false)
      expect(commands().slice(n)).toEqual([{ op: 'symbol', pane: 'p2', inst: RELIANCE }])
    })

    test('a pick for a pane that is gone goes to the active pane; a grid of one is not maximized', async () => {
      await setup()
      await open()
      await load()
      await ready()
      const n = commands().length
      await searched({ inst: RELIANCE, pane: 'p9' })
      expect(commands().slice(n)).toEqual([{ op: 'symbol', pane: 'p0', inst: RELIANCE }])
    })

    test('a pick made while the chart is not ready waits for it', async () => {
      await setup()
      await open()
      await load()
      await searched({ inst: RELIANCE, pane: 'p0' })
      expect(commands()).toEqual([])
      await ready()
      expect(commands()).toEqual([{ op: 'symbol', pane: 'p0', inst: RELIANCE }])
    })

    test('back from the search with no pick: the focus is back on the top bar symbol, or inside the pane whose menu opened it', async () => {
      await readyOnFour('p0')
      await focusPane('p1')
      await arrive('topbar-symbol')
      await press('topbar-symbol')
      const button = screen.getByTestId('topbar-symbol')
      let asked = mockAsks.length
      await searched(null)
      // asked for the focus as it is, never made again (task 9b, from the owner's TV)
      expect(screen.getByTestId('topbar-symbol')).toBe(button)
      expect(mockAsks.slice(asked)).toEqual(['topbar-symbol'])
      // the hint names no place until the focus is reported
      expect(hint()).toBe(HINT_COPY.none)
      await arrive('topbar-symbol')
      expect(hint()).toBe(HINT_COPY.topBar)
      // from the pane menu, opened inside p1
      expect(await pressBack()).toBe(true)
      await arrive('pane-overlay-p1')
      await press('pane-overlay-p1')
      await press('pane-entered-p1')
      await press('pane-menu-symbol')
      expect(mockRouter.push).toHaveBeenLastCalledWith('/search?pane=p1')
      await pass(MENU_CLOSE_WAIT_MS)
      const inside = screen.getByTestId('pane-entered-p1')
      asked = mockAsks.length
      await searched(null)
      expect(screen.queryByTestId('pane-menu')).toBeNull()
      // the pane it was opened inside, asked as it is: still entered, never made again
      expect(screen.getByTestId('pane-entered-p1')).toBe(inside)
      expect(mockAsks.slice(asked)).toEqual(['pane-entered-p1'])
      expect(hint()).toBe(HINT_COPY.none)
      await arrive('pane-entered-p1')
      expect(hint()).toBe(PANE_HINT)
    })

    test("the remote's search and microphone keys do nothing on the chart: no search opens, and the focus and its hint stay (ruling M2-R21)", async () => {
      await readyOnFour('p0')
      await focusPane('p1')
      const before = hint()
      const n = commands().length
      // whatever name a remote's search or microphone key might reach the app under
      for (const key of ['search', 'voiceAssist', 'voice', 'mic', 'assist']) {
        await tv(key)
        await tv(key, 1)
      }
      await pass(1_000)
      expect(mockRouter.push).not.toHaveBeenCalled()
      expect(commands().slice(n)).toEqual([])
      expect(hint()).toBe(before)
      expect(screen.queryByTestId('pane-entered-p1')).toBeNull()
      // the symbol still opens the search, and only the search: no route parameter but the pane
      await press('topbar-symbol')
      expect(mockRouter.push).toHaveBeenLastCalledWith('/search?pane=p1')
    })

    test('the top bar keeps what a trader needs of an option or a future: underlying, strike and side, then a compact expiry (C1; task 10, C2)', async () => {
      await readyOnFour('p0')
      for (const [symbol, label] of [
        ['NIFTY02DEC2626000CE', 'NIFTY 26000 CE 2 Dec'],
        ['NIFTY02DEC2626000PE', 'NIFTY 26000 PE 2 Dec'],
        ['BANKNIFTY29DEC26FUT', 'BANKNIFTY FUT 29 Dec'],
        // a year away: the year too, so it never looks like next week's
        ['NIFTY02DEC2726000CE', 'NIFTY 26000 CE 2 Dec 2027'],
      ] as const) {
        await event({ name: 'pane', pane: { ...four(0), symbol, exchange: 'NFO' } })
        expect([symbol, text('topbar-symbol')]).toEqual([symbol, label])
      }
    })

    // ── fix round 1: the symbol is never the button that gives up width (C1) ─────────────────
    const BAR = [
      'topbar-symbol',
      'topbar-interval',
      'topbar-charttype',
      'topbar-indicators',
      'top-layout',
      'top-settings',
    ]
    /** openalgo-charts 2.7.5's chart types (chartTypeChoices, chartTypeLabel): the page's catalog. */
    const LIBRARY_CHART_TYPES = [
      { id: 'candlestick', name: 'Candles' },
      { id: 'hollow-candle', name: 'Hollow candles' },
      { id: 'volume-candle', name: 'Volume candles' },
      { id: 'bar', name: 'Bars' },
      { id: 'high-low', name: 'High-low' },
      { id: 'line', name: 'Line' },
      { id: 'line-markers', name: 'Line with markers' },
      { id: 'step', name: 'Step line' },
      { id: 'area', name: 'Area' },
      { id: 'hlc-area', name: 'HLC area' },
      { id: 'baseline', name: 'Baseline' },
    ]
    /**
     * The top bar as the TV lays it out (jest lays nothing out; test/helpers/textWidth measures in
     * Roboto at body size): each button is its words plus its padding and ring, gives up width as
     * its style says and never goes below its padding and ring; the row is the 960 dp screen inside
     * the safe area, less the gaps and the spacer at its least.
     */
    function topBarLaidOut(wider = 1) {
      const boxes = BAR.map((id) => {
        const s = look(id)
        const edge = 2 * Number(s.paddingHorizontal) + 2 * Number(s.borderWidth)
        return {
          basis: wider * textWidth(text(id), size.body) + edge,
          shrink: Number(s.flexShrink ?? 0),
          min: Math.max(Number(s.minWidth ?? 0), edge),
        }
      })
      const bar = screen.getByTestId('chart-top-bar')
      const kids = bar.children.map((k) => k as { props: { testID?: string; style?: unknown } })
      const spacer = kids.find((k) => k.props.testID === undefined)
      const spacerMin = Number(
        (Object.assign({}, ...[spacer?.props.style].flat(9)) as Record<string, unknown>).minWidth,
      )
      const room =
        960 -
        2 * Number(look('screen').paddingHorizontal) -
        (bar.children.length - 1) * Number(look('chart-top-bar').gap) -
        spacerMin
      const widths = flexRow(boxes, room)
      const whole = BAR.filter((_, i) => (widths[i] ?? 0) >= (boxes[i]?.basis ?? 0) - 0.01)
      return { whole, used: widths.reduce((sum, w) => sum + w, 0), room }
    }

    // Task 9b, from the owner's TV (08ffe70): beside NATURALGAS 325 CE 23 Dec the chart type read
    // "Can..." although Roboto said the row fits, so the TV's words are wider than the table's.
    // The symbol gives way first, its words ending in an ellipsis; no other pill is ever cut.
    test('in a full row the symbol gives up width first, its words ending in an ellipsis: the chart type, the interval, Indicators, Layout and Settings never shrink (task 9b, from the owner’s TV)', async () => {
      await readyOnFour('p0')
      await event({
        name: 'pane',
        pane: { ...four(0), symbol: 'NATURALGAS23DEC26325CE', exchange: 'MCX' },
      })
      expect(text('topbar-symbol')).toBe('NATURALGAS 325 CE 23 Dec')
      // React Native's flexShrink is 0 unless a style sets it: these keep their width
      for (const id of [
        'topbar-interval',
        'topbar-charttype',
        'topbar-indicators',
        'top-layout',
        'top-settings',
      ]) {
        expect([id, look(id).flexShrink ?? 0]).toEqual([id, 0])
      }
      expect(look('topbar-symbol')).toEqual(expect.objectContaining({ flexShrink: 1, minWidth: 0 }))
      // its words end in an ellipsis on one line where it gives up width
      const words = screen.getByText('NATURALGAS 325 CE 23 Dec')
      expect(words.props.numberOfLines).toBe(1)
      expect(words.props.ellipsizeMode ?? 'tail').toBe('tail')
    })

    test('measured in Roboto on the 960 dp screen, with the longest options the app can show beside every chart type the library has, every pill but the symbol stays whole and the row fits (C1; task 10, C5; task 9b)', async () => {
      await readyOnFour('p0', { catalog: { chartTypes: LIBRARY_CHART_TYPES, studies: [] } })
      const LONG = [
        ['MIDCPNIFTY30DEC2613250PE', 'NFO', 'MIDCPNIFTY 13250 PE 30 Dec'],
        ['NIFTYNXT5030DEC2672500CE', 'NFO', 'NIFTYNXT50 72500 CE 30 Dec'],
        ['NATURALGAS23DEC26325CE', 'MCX', 'NATURALGAS 325 CE 23 Dec'],
        ['BANKNIFTY30DEC2656000CE', 'NFO', 'BANKNIFTY 56000 CE 30 Dec'],
        ['BAJAJ-AUTO30DEC2610000CE', 'NFO', 'BAJAJ-AUTO 10000 CE 30 Dec'],
        ['NATURALGAS26DEC26325.5CE', 'MCX', 'NATURALGAS 325.5 CE 26 Dec'],
        // the widest any other symbol can be: 15 capital Ws and the ellipsis
        ['WWWWWWWWWWWWWWWWWWWW', 'NSE', 'WWWWWWWWWWWWWWW…'],
      ] as const
      for (const [symbol, exchange, label] of LONG) {
        for (const t of LIBRARY_CHART_TYPES) {
          // a four-character interval, wider than any the web lists
          const pane = { ...four(0), symbol, exchange, interval: '240m', chartType: t.id }
          await event({ name: 'pane', pane })
          expect([symbol, text('topbar-symbol'), text('topbar-charttype')]).toEqual([
            symbol,
            label,
            t.name,
          ])
          const { whole, used, room } = topBarLaidOut()
          expect([symbol, t.id, whole]).toEqual([
            symbol,
            t.id,
            expect.arrayContaining([
              'topbar-interval',
              'topbar-charttype',
              'topbar-indicators',
              'top-layout',
              'top-settings',
            ]),
          ])
          expect([symbol, t.id, used <= room + 0.01]).toEqual([symbol, t.id, true])
          // and words wider than Roboto's by a tenth (the TV's) still cut only the symbol
          const wide = topBarLaidOut(1.1)
          expect([symbol, t.id, wide.whole]).toEqual([
            symbol,
            t.id,
            expect.arrayContaining([
              'topbar-interval',
              'topbar-charttype',
              'topbar-indicators',
              'top-layout',
              'top-settings',
            ]),
          ])
          expect([symbol, t.id, wide.used <= wide.room + 0.01]).toEqual([symbol, t.id, true])
        }
      }
      // a weekly NIFTY option at Candles and 15m: every word whole, nothing gives up width
      await event({
        name: 'pane',
        pane: { ...four(0), symbol: 'NIFTY02DEC2626000CE', exchange: 'NFO', interval: '15m' },
      })
      const weekly = topBarLaidOut()
      expect(weekly.whole).toEqual(BAR)
      // the room the six buttons share: 960 dp less the safe area, six gaps and the spacer
      expect(weekly.room).toBe(960 - 2 * 48 - 6 * 8 - 8)
    })

    test("Sync now on the sync line is a pill as the top bar's buttons are, inside the line, which lies over the chart (C2)", async () => {
      chartSync = fakeChartSync({ epoch: 1, status: { kind: 'changed' } })
      await readyOnFour('p0')
      expect(look('chart-sync-now')).toMatchObject({
        borderRadius: 999,
        backgroundColor: tokens.dark.secondary,
        borderWidth: 3,
        borderColor: tokens.dark.border,
      })
      expect(text('chart-sync-now')).toBe('Sync now')
      // over the chart's top edge, not in the layout: the chart keeps its size
      expect(look('chart-sync-line')).toMatchObject({ position: 'absolute', top: 0 })
      const parts = screen
        .getByTestId('screen')
        .children.map((c) => (c as { props: { testID?: string } }).props.testID)
      expect(parts).toEqual(['chart-top-bar', 'chart-area', 'chart-toolbar', 'chart-hint'])
      await arrive('chart-sync-now')
      expect(look('chart-sync-now')).toMatchObject({ borderColor: tokens.dark.primary })
      expect(hint()).toBe(HINT_COPY.syncNow)
    })

    test("a change the page refuses shows 'Could not change the interval' over the chart for 4 s (C5)", async () => {
      await readyOnFour('p0')
      await press('topbar-interval')
      await press('pane-menu-interval-1m')
      expect(commands().at(-1)).toEqual({ op: 'interval', pane: 'p0', interval: '1m' })
      const logged = expectLog('warn', /\[chart\] page error: The chart has no 1m interval\.$/)
      await event({ name: 'error', message: 'The chart has no 1m interval.', pane: 'p0' })
      expect(logged).toHaveLength(1)
      expect(text('chart-refused')).toBe('Could not change the interval')
      expect(look('chart-refused')).toMatchObject({ position: 'absolute' })
      expect(screen.getByTestId('chart-refused').props.focusable).not.toBe(true)
      await pass(3_800)
      expect(screen.getByTestId('chart-refused')).toBeTruthy()
      await pass(300)
      expect(screen.queryByTestId('chart-refused')).toBeNull()
    })

    test('a quick double press on the symbol opens one search, not two (task 10, C6)', async () => {
      await readyOnFour('p0')
      await focusPane('p1')
      await fireEvent.press(screen.getByTestId('topbar-symbol'))
      await fireEvent.press(screen.getByTestId('topbar-symbol'))
      await settle()
      expect(mockRouter.push).toHaveBeenCalledTimes(1)
      // back from the search: the next press opens it again
      await searched(null)
      await pass(1_000)
      await press('topbar-symbol')
      expect(mockRouter.push).toHaveBeenCalledTimes(2)
    })

    test('picking the symbol the pane already shows is no TV change: the pane opens, and no symbol is posted (task 10, C9)', async () => {
      chartSync = fakeChartSync({ epoch: 1 })
      await readyOnFour('p0')
      await focusPane('p2')
      await press('topbar-symbol')
      const n = commands().length
      const asked = mockAsks.length
      await searched({ inst: { exchange: 'NSE_INDEX', symbol: 'BANKNIFTY' }, pane: 'p2' })
      // the grid stays as it was (ruling M2-R22): nothing to post at all
      expect(commands().slice(n)).toEqual([])
      expect(mockAsks.slice(asked)).toEqual(['pane-overlay-p2'])
      await pass(10_000)
      expect(chartSync.tvChanges).toBe(0)
    })
  })

  describe('the watchlist from the bottom row (Milestone 3, task 5; rulings M3-R1, M3-R2)', () => {
    const look = (id: string) =>
      Object.assign({}, ...[screen.getByTestId(id).props.style].flat(9)) as Record<string, unknown>
    const arrive = async (id: string) => {
      await fireEvent(screen.getByTestId(id), 'focus')
      await settle()
    }
    const four = (i: number) => FOUR[i] as (typeof FOUR)[number]
    const RELIANCE = { exchange: 'NSE', symbol: 'RELIANCE' }
    /** The watchlist over the chart, which picks `inst` for the chart (or nothing) and goes back. */
    async function watchlisted(inst: typeof RELIANCE | null) {
      await setFocus(false)
      if (inst !== null) await act(async () => pickForChart(inst))
      await setFocus(true)
    }

    test('Watchlist opens /watchlist once on a quick double press, and again once back from it', async () => {
      await readyOnFour('p0')
      await focusPane('p2')
      await arrive('tool-watchlist')
      await fireEvent.press(screen.getByTestId('tool-watchlist'))
      await fireEvent.press(screen.getByTestId('tool-watchlist'))
      await settle()
      expect(mockRouter.push).toHaveBeenCalledTimes(1)
      expect(mockRouter.push).toHaveBeenLastCalledWith('/watchlist')
      // the guard is the search's own (task 10, C6), for every screen the chart opens
      expect(SEARCH_OPEN_GUARD_MS).toBe(1_000)
      // back from it: the next press opens it again
      await watchlisted(null)
      await pass(SEARCH_OPEN_GUARD_MS)
      await press('tool-watchlist')
      expect(mockRouter.push).toHaveBeenCalledTimes(2)
      // and the symbol search, opened after it, is guarded as before
      await setFocus(false)
      await setFocus(true)
      await pass(SEARCH_OPEN_GUARD_MS)
      await press('topbar-symbol')
      await press('topbar-symbol')
      expect(mockRouter.push).toHaveBeenCalledTimes(3)
      expect(mockRouter.push).toHaveBeenLastCalledWith('/search?pane=p2')
    })

    test("Back from the watchlist with no pick gives the bottom row's Watchlist the focus", async () => {
      await readyOnFour('p0')
      await focusPane('p3')
      await arrive('tool-watchlist')
      await press('tool-watchlist')
      const button = screen.getByTestId('tool-watchlist')
      expect(button.props.hasTVPreferredFocus).toBeFalsy()
      const n = commands().length
      const before = new Set(preferredNow())
      const asked = mockAsks.length
      await watchlisted(null)
      // asked for the focus as it is, never made again (task 9b: on the TV a view made again
      // while the chart came back was lost, and so was the view Android would have put back)
      expect(screen.getByTestId('tool-watchlist')).toBe(button)
      expect(mockAsks.slice(asked)).toEqual(['tool-watchlist'])
      // nothing is made preferred (on the TV each one would ask)
      expect(preferredNow().filter((v) => !before.has(v))).toEqual([])
      // the hint names no place until the focus is reported there
      expect(hint()).toBe(HINT_COPY.none)
      await arrive('tool-watchlist')
      expect(hint()).toBe(TOOL_HINT.open)
      // nothing was posted to the chart
      expect(commands().slice(n)).toEqual([])
      // Up from it still goes to the pane the focus came down from
      expect(upOf('tool-watchlist')).toBe('pane-overlay-p3')
    })

    test('an old ask never takes the focus again: the row made again after a page that could not be shown (Reload) does not pull the focus to Watchlist', async () => {
      await readyOnFour('p0')
      await focusPane('p3')
      await press('tool-watchlist')
      const asked = mockAsks.length
      await watchlisted(null)
      expect(mockAsks.slice(asked)).toEqual(['tool-watchlist'])
      await arrive('tool-watchlist')
      // the renderer lost twice within a minute: the page cannot be shown, and the row goes
      const rebuilt = expectLog(
        'warn',
        /\[chart\] the chart was closed to free memory: built again$/,
      )
      await act(async () => host().onGone())
      await pass(20)
      expect(rebuilt).toHaveLength(1)
      await load()
      await ready({ ...READY, panes: FOUR, active: 'p0' })
      await act(async () => host().onGone())
      await pass(20)
      expect(screen.getByTestId('chart-failed')).toBeTruthy()
      expect(screen.queryByTestId('chart-toolbar')).toBeNull()
      // Reload: the chart loads again and the row is made again, with no button asking for the
      // focus (on the TV a preferred button made now would take it from where the remote is)
      await press('chart-reload')
      expect(screen.getByTestId('chart-toolbar')).toBeTruthy()
      expect(screen.getByTestId('tool-watchlist').props.hasTVPreferredFocus).toBeFalsy()
      const quiet = mockAsks.length
      await pass(FOCUS_ASK_BOUND_MS)
      expect(mockAsks.slice(quiet)).toEqual([])
      // a new ask after it is still heard
      await press('tool-watchlist')
      await watchlisted(null)
      expect(mockAsks.slice(quiet)).toEqual(['tool-watchlist'])
    })

    test("a pick from the watchlist goes into the active pane: in 2 x 2 the grid stays as it was and that pane has the focus, and it is markTvChange'd once shown (ruling M3-R2, as M2-R22)", async () => {
      chartSync = fakeChartSync({ epoch: 1 })
      await readyOnFour('p0')
      await focusPane('p2')
      await arrive('tool-watchlist')
      await press('tool-watchlist')
      expect(mockRouter.push).toHaveBeenLastCalledWith('/watchlist')
      const n = commands().length
      const asked = mockAsks.length
      await watchlisted(RELIANCE)
      // into p2, the active pane; no maximize, no other command
      expect(commands().slice(n)).toEqual([{ op: 'symbol', pane: 'p2', inst: RELIANCE }])
      expect(useGridStore.getState().pick).toBeNull()
      // the four overlays stay, and that pane is asked for the focus, in the grid: not the
      // Watchlist button
      expect(overlayIds()).toEqual([
        'pane-overlay-p0',
        'pane-overlay-p1',
        'pane-overlay-p2',
        'pane-overlay-p3',
      ])
      expect(mockAsks.slice(asked)).toEqual(['pane-overlay-p2'])
      expect(screen.getByTestId('tool-watchlist').props.hasTVPreferredFocus).toBeFalsy()
      // the hint waits for the focus: no grid hint before the pane has it
      expect(hint()).toBe(HINT_COPY.none)
      await arrive('pane-overlay-p2')
      expect(hint()).toBe(gridHint({ top: false, bottom: true }))
      // the TV's change once the page shows it, once
      expect(chartSync.tvChanges).toBe(0)
      await event({ name: 'pane', pane: { ...four(2), ...RELIANCE, status: 'loading' } })
      expect(chartSync.tvChanges).toBe(1)
      await event({ name: 'pane', pane: { ...four(2), ...RELIANCE, status: 'ready' } })
      await pass(10_000)
      expect(chartSync.tvChanges).toBe(1)
      // nothing is maximized: Back in the grid is the app's
      expect(useGridStore.getState().maximized).toBeNull()
      expect(await pressBack()).toBe(false)
      expect(commands().slice(n)).toEqual([{ op: 'symbol', pane: 'p2', inst: RELIANCE }])
    })

    test('a pick from the watchlist in 1 x 1 goes into the one pane, and nothing is maximized', async () => {
      chartSync = fakeChartSync({ epoch: 1 })
      await setup()
      await open()
      await load()
      await ready()
      await hostLaidOut()
      await event({
        name: 'layout',
        cells: [{ id: 'p0', x: 0, y: 0, w: 1728, h: 884 }],
        maximized: null,
        viewport: VIEWPORT,
      })
      await press('tool-watchlist')
      const n = commands().length
      const asked = mockAsks.length
      await watchlisted(RELIANCE)
      expect(commands().slice(n)).toEqual([{ op: 'symbol', pane: 'p0', inst: RELIANCE }])
      expect(mockAsks.slice(asked)).toEqual(['pane-overlay-p0'])
      await event({ name: 'pane', pane: { ...PANE, ...RELIANCE, status: 'ready' } })
      expect(chartSync.tvChanges).toBe(1)
    })

    test('with /watchlist in front, every pane is switched off and its live subscription released (design 6.3)', async () => {
      const { s, svc } = await setup({}, { wsUrl: WS_URL })
      s.ws.last().serverOpen()
      s.ws.last().serverSend(AUTH_OK)
      await pass(0)
      /** The quotes the feed holds for the page now, by key. */
      const held = new Map<string, number>()
      const acquire = svc.realtime.acquire
      jest.spyOn(svc.realtime, 'acquire').mockImplementation((r) => {
        const k = `${r.exchange}:${r.symbol}`
        held.set(k, (held.get(k) ?? 0) + 1)
        const release = acquire(r)
        return () => {
          const left = (held.get(k) ?? 1) - 1
          if (left === 0) held.delete(k)
          else held.set(k, left)
          release()
        }
      })
      await open()
      await load()
      await sock(1, { op: 'open', url: DOM_WS_URL })
      await send(1, { action: 'authenticate', api_key: '__native__' })
      await send(1, { action: 'subscribe', symbol: 'NIFTY', exchange: 'NSE_INDEX', mode: 1 })
      await ready()
      expect([...held.keys()]).toEqual(['NSE_INDEX:NIFTY'])

      await press('tool-watchlist')
      expect(mockRouter.push).toHaveBeenLastCalledWith('/watchlist')
      await setFocus(false)
      // every pane off: the page stops each pane's live feed and polls (grid.test.ts) ...
      expect(pushes(GRID_TOPICS.visible)).toEqual([false])
      // ... and lets its subscription go, which leaves the feed holding nothing for the chart
      await send(1, { action: 'unsubscribe', symbol: 'NIFTY', exchange: 'NSE_INDEX', mode: 1 })
      expect(held.size).toBe(0)
      // native holds the page's requests back while the watchlist is in front
      const history = request(7, '/api/v1/history', {
        symbol: 'NIFTY',
        exchange: 'NSE_INDEX',
        interval: '5m',
        start_date: '2026-11-24',
        end_date: '2026-12-01',
      })
      await answered()
      expect(history.reply).toBeNull()
      // back from it: on again, redrawn, and the request answered
      await setFocus(true)
      await answered()
      expect(pushes(GRID_TOPICS.visible)).toEqual([false, true])
      expect(pushes(GRID_TOPICS.redraw)).toEqual([null])
      expect(history.reply?.status).toBe(200)
    })

    test("hints: Watchlist says 'OK: open', the tools 'OK: apply', both with Left/Right; the top bar says 'OK: open' on Layout and Settings and 'OK: change' on the value buttons", async () => {
      await readyOnFour('p0')
      await focusPane('p2')
      await arrive('tool-watchlist')
      expect(hint()).toBe(TOOL_HINT.open)
      expect(TOOL_HINT.open).toBe('OK: open · Left/Right: move · Up: back to the chart')
      await arrive('chart-tool-zoom-out')
      expect(hint()).toBe(HINT_COPY.toolbar)
      expect(HINT_COPY.toolbar).toBe('OK: apply · Left/Right: move · Up: back to the chart')
      await arrive('tool-watchlist')
      expect(hint()).toBe(TOOL_HINT.open)
      // the top bar (design 5.3): Layout and Settings open something, the value buttons change it
      for (const id of ['top-layout', 'top-settings']) {
        await arrive(id)
        expect([id, hint()]).toEqual([id, HINT_COPY.topBarOpen])
      }
      expect(HINT_COPY.topBarOpen).toBe('OK: open · Left/Right: move · Down: chart')
      for (const id of [
        'topbar-symbol',
        'topbar-interval',
        'topbar-charttype',
        'topbar-indicators',
      ]) {
        await arrive(id)
        expect([id, hint()]).toEqual([id, HINT_COPY.topBar])
      }
      // and from the top bar back down to the row, its own again
      await arrive('top-settings')
      await arrive('tool-watchlist')
      expect(hint()).toBe(TOOL_HINT.open)
      await arrive('chart-tool-grid')
      expect(hint()).toBe(HINT_COPY.toolbar)
    })

    test('measured in Roboto, the fullest bottom row fits in 864 dp: Watchlist, Option chain, Zoom in, Zoom out, Reset view and Grid lines: Off, with their padding, ring and the focus grow, and the row gaps (Review Focus 1)', async () => {
      await readyOnFour('p0', { gridLines: false })
      expect(text('chart-tool-grid')).toBe('Grid lines: Off')
      /** A button's box: its words at the size its label is drawn at, its padding and its ring. */
      const box = (id: string, words: string = text(id)) => {
        const s = look(id)
        // the native text view: its style is the one the TV draws with
        const label = screen.getByTestId(id).queryAll((n) => n.type === 'Text')[0]
        const fontSize = Number(
          (Object.assign({}, ...[label?.props.style].flat(9)) as Record<string, unknown>).fontSize,
        )
        return {
          fontSize,
          width:
            textWidth(words, fontSize) +
            2 * Number(s.paddingHorizontal) +
            2 * Number(s.borderWidth),
        }
      }
      // the real buttons' size: the body text the top bar's pills have (no dense pills here)
      for (const id of ROW) expect([id, box(id).fontSize]).toEqual([id, size.body])
      expect(text('tool-optionchain')).toBe('Option chain')
      const widths = ROW.map((id) => box(id).width)
      expect(widths).toHaveLength(6)
      const gap = Number(look('chart-toolbar').gap)
      // the focused button grows to 1.05 (design 5.0): the widest one's grow is room the row keeps
      const grow = Math.max(...widths) * (focusRing.scale - 1)
      const used = widths.reduce((sum, w) => sum + w, 0) + (widths.length - 1) * gap + grow
      const room = 960 - 2 * Number(look('screen').paddingHorizontal)
      expect(room).toBe(864)
      expect({ used: Math.ceil(used), fits: used <= room }).toEqual({
        used: Math.ceil(used),
        fits: true,
      })
    })
  })

  describe('the option chain from the bottom row, Settings, and the hints the row and the grid give (Milestone 3, task 8; rulings M3-R1, M3-R2)', () => {
    const arrive = async (id: string) => {
      await fireEvent(screen.getByTestId(id), 'focus')
      await settle()
    }
    const CALL = { exchange: 'NFO', symbol: 'NIFTY02DEC2626000CE' }
    /** The 2 x 2 with a weekly NIFTY call in p2. */
    async function readyWithCall(active = 'p0') {
      await setup()
      await open()
      await load()
      const panes = FOUR.map((p) => (p.id === 'p2' ? { ...p, ...CALL } : p))
      await ready({ ...READY, panes, active })
      await hostLaidOut()
      await event({ name: 'layout', cells: CELLS, maximized: null, viewport: VIEWPORT })
    }
    /** A screen over the chart, which picks `inst` for the chart (or nothing) and goes back. */
    async function away(inst: { exchange: string; symbol: string } | null) {
      await setFocus(false)
      if (inst !== null) await act(async () => pickForChart(inst))
      await setFocus(true)
    }

    test("Option chain opens /optionchain?exchange=NFO&symbol=NIFTY02DEC2626000CE for the active pane once on a double press (the 1,000 ms guard), and Back with no pick focuses the row's Option chain", async () => {
      await readyWithCall('p0')
      await focusPane('p2')
      await arrive('tool-optionchain')
      expect(text('tool-optionchain')).toBe(CHART_COPY.optionChain)
      expect(CHART_COPY.optionChain).toBe('Option chain')
      expect(hint()).toBe(TOOL_HINT.open)
      await fireEvent.press(screen.getByTestId('tool-optionchain'))
      await fireEvent.press(screen.getByTestId('tool-optionchain'))
      await settle()
      expect(mockRouter.push).toHaveBeenCalledTimes(1)
      expect(mockRouter.push).toHaveBeenLastCalledWith(
        '/optionchain?exchange=NFO&symbol=NIFTY02DEC2626000CE',
      )
      expect(optionChainHref(CALL)).toBe('/optionchain?exchange=NFO&symbol=NIFTY02DEC2626000CE')
      // each part encoded; no pane: the default chain
      expect(optionChainHref({ exchange: 'NSE', symbol: 'M&M' })).toBe(
        '/optionchain?exchange=NSE&symbol=M%26M',
      )
      expect(optionChainHref(null)).toBe('/optionchain')
      expect(watchlistHref).toBe('/watchlist')
      // Back with no pick: Option chain asked for the focus as it is, and nothing else
      const button = screen.getByTestId('tool-optionchain')
      const before = new Set(preferredNow())
      const n = commands().length
      const asked = mockAsks.length
      await away(null)
      expect(screen.getByTestId('tool-optionchain')).toBe(button)
      expect(mockAsks.slice(asked)).toEqual(['tool-optionchain'])
      expect(preferredNow().filter((v) => !before.has(v))).toEqual([])
      expect(commands().slice(n)).toEqual([])
      await arrive('tool-optionchain')
      expect(hint()).toBe(TOOL_HINT.open)
      // Up from it still goes to the pane the focus came down from
      expect(upOf('tool-optionchain')).toBe('pane-overlay-p2')
      // back from it, the next press opens it again, for the pane active then
      await pass(SEARCH_OPEN_GUARD_MS)
      await focusPane('p0')
      await press('tool-optionchain')
      expect(mockRouter.push).toHaveBeenCalledTimes(2)
      expect(mockRouter.push).toHaveBeenLastCalledWith(
        '/optionchain?exchange=NSE_INDEX&symbol=NIFTY',
      )
    })

    test('Left/Right move through Watchlist, Option chain, Zoom in, Zoom out, Reset view and Grid lines; Down from a bottom-row pane still enters the row at Watchlist', async () => {
      await readyWithCall('p0')
      const row = screen.getByTestId('chart-toolbar')
      // left to right as the focus engine moves along the row
      expect(row.children.map((c) => (c as { props: { testID?: string } }).props.testID)).toEqual(
        ROW,
      )
      // the row's guide is entered at its first button, whichever pane Down comes from
      expect(row.props).toMatchObject({
        trapFocusDown: true,
        trapFocusLeft: true,
        trapFocusRight: true,
      })
      await focusPane('p3')
      expect(hint()).toBe(gridHint({ top: false, bottom: true }))
      expect(gridHint({ top: false, bottom: true })).toBe(
        'OK: open chart · Down: watchlist and tools · Up: move',
      )
      for (const id of ROW) {
        await arrive(id)
        expect([id, hint()]).toEqual([
          id,
          id.startsWith('tool-') ? TOOL_HINT.open : HINT_COPY.toolbar,
        ])
      }
    })

    test("while the chart loads, Watchlist and Option chain are the row's only buttons: their hint offers Left/Right between them", async () => {
      await setup()
      await open()
      await load()
      // the tools are dimmed and passed by; the two open buttons are not
      for (const id of TOOLS)
        expect([id, screen.getByTestId(id).props.focusable]).toEqual([id, false])
      for (const id of ['tool-watchlist', 'tool-optionchain']) {
        expect([id, screen.getByTestId(id).props.focusable]).not.toEqual([id, false])
        await arrive(id)
        expect([id, hint()]).toEqual([id, toolHint({ open: true, others: true })])
      }
      expect(toolHint({ open: true, others: true })).toBe(TOOL_HINT.open)
      // the option chain opens while the chart loads, on its default (no pane yet)
      await press('tool-optionchain')
      expect(mockRouter.push).toHaveBeenLastCalledWith('/optionchain')
    })

    test('a leg picked on the option chain goes into the active pane: in 2 x 2 the grid stays and that pane has the focus (ruling M3-R2)', async () => {
      chartSync = fakeChartSync({ epoch: 1 })
      await readyWithCall('p0')
      await focusPane('p1')
      await press('tool-optionchain')
      expect(mockRouter.push).toHaveBeenLastCalledWith('/optionchain?exchange=NSE&symbol=INFY')
      const n = commands().length
      const asked = mockAsks.length
      const leg = { exchange: 'NFO', symbol: 'INFY30DEC261800CE' }
      await away(leg)
      expect(commands().slice(n)).toEqual([{ op: 'symbol', pane: 'p1', inst: leg }])
      expect(overlayIds()).toHaveLength(4)
      // the pane the leg went into is asked for the focus, not the button the chain opened from
      expect(mockAsks.slice(asked)).toEqual(['pane-overlay-p1'])
      expect(screen.getByTestId('tool-optionchain').props.hasTVPreferredFocus).toBeFalsy()
      expect(useGridStore.getState().maximized).toBeNull()
    })

    test('with /optionchain in front, every pane is switched off and its live subscription released (design 6.3)', async () => {
      const { s, svc } = await setup({}, { wsUrl: WS_URL })
      s.ws.last().serverOpen()
      s.ws.last().serverSend(AUTH_OK)
      await pass(0)
      const held = new Map<string, number>()
      const acquire = svc.realtime.acquire
      jest.spyOn(svc.realtime, 'acquire').mockImplementation((r) => {
        const k = `${r.exchange}:${r.symbol}`
        held.set(k, (held.get(k) ?? 0) + 1)
        const release = acquire(r)
        return () => {
          const left = (held.get(k) ?? 1) - 1
          if (left === 0) held.delete(k)
          else held.set(k, left)
          release()
        }
      })
      await open()
      await load()
      await sock(1, { op: 'open', url: DOM_WS_URL })
      await send(1, { action: 'authenticate', api_key: '__native__' })
      await send(1, { action: 'subscribe', symbol: 'NIFTY', exchange: 'NSE_INDEX', mode: 1 })
      await ready()
      expect([...held.keys()]).toEqual(['NSE_INDEX:NIFTY'])
      await press('tool-optionchain')
      expect(mockRouter.push).toHaveBeenLastCalledWith(
        '/optionchain?exchange=NSE_INDEX&symbol=NIFTY',
      )
      await setFocus(false)
      expect(pushes(GRID_TOPICS.visible)).toEqual([false])
      await send(1, { action: 'unsubscribe', symbol: 'NIFTY', exchange: 'NSE_INDEX', mode: 1 })
      expect(held.size).toBe(0)
      await setFocus(true)
      await answered()
      expect(pushes(GRID_TOPICS.visible)).toEqual([false, true])
    })

    test("Settings opens once on a quick double press, through the same guard, and Back from it with no change gives the top bar's Settings the focus", async () => {
      await readyOnFour('p0')
      await focusPane('p0')
      await arrive('top-settings')
      await fireEvent.press(screen.getByTestId('top-settings'))
      await fireEvent.press(screen.getByTestId('top-settings'))
      await settle()
      expect(mockRouter.push).toHaveBeenCalledTimes(1)
      expect(mockRouter.push).toHaveBeenLastCalledWith('/settings')
      const button = screen.getByTestId('top-settings')
      const before = new Set(preferredNow())
      const asked = mockAsks.length
      await away(null)
      expect(screen.getByTestId('top-settings')).toBe(button)
      expect(mockAsks.slice(asked)).toEqual(['top-settings'])
      expect(preferredNow().filter((v) => !before.has(v))).toEqual([])
      expect(hint()).toBe(HINT_COPY.none)
      await arrive('top-settings')
      expect(hint()).toBe(HINT_COPY.topBarOpen)
      // back from it, the next press opens it again
      await pass(SEARCH_OPEN_GUARD_MS)
      await press('top-settings')
      expect(mockRouter.push).toHaveBeenCalledTimes(2)
    })
  })

  // The owner's TV, build 08ffe70 (2 Dec 07:48-08:03 IST): every return to the chart left no view
  // focused. On Android TV the chart's views are attached again only after the navigation state
  // (and useIsFocused) has changed; a view made preferred before then took a focus that was
  // cleared as the screen was put back, and Android then restored the view it had saved, which
  // the remake had taken away (or, after a leg pick, the Option chain button). Now the asked place
  // is asked as it is, again every 100 ms until it reports the focus, for up to 1.5 s; the hint
  // waits for the report; and with no focus at the bound the active pane's overlay is asked.
  describe('back to the chart: the asked place takes the focus (task 9b, the owner’s TV)', () => {
    const arrive = async (id: string) => {
      await fireEvent(screen.getByTestId(id), 'focus')
      await settle()
    }
    /** A focus or a blur the TV reports, with no time passing. */
    const report = (id: string, what: 'focus' | 'blur') =>
      act(async () => {
        fireEvent(screen.getByTestId(id), what)
      })
    /** A remote key down, with no time passing. */
    const keyDown = (eventType: string) =>
      act(async () => {
        for (const key of [...keys]) key({ eventType, eventKeyAction: 0 })
      })
    async function away(inst: { exchange: string; symbol: string } | null) {
      await setFocus(false)
      if (inst !== null) await act(async () => pickForChart(inst))
      await setFocus(true)
    }
    const BOUND_ASKS = FOCUS_ASK_BOUND_MS / FOCUS_ASK_EVERY_MS

    test('the ask is made again every 100 ms until the asked view reports the focus, and then stops; the hint names no place until the report', async () => {
      await readyOnFour('p0')
      await focusPane('p3')
      await arrive('tool-watchlist')
      await press('tool-watchlist')
      const asked = mockAsks.length
      await away(null)
      expect(mockAsks.slice(asked)).toEqual(['tool-watchlist'])
      expect(hint()).toBe(HINT_COPY.none)
      await pass(3 * FOCUS_ASK_EVERY_MS)
      expect(mockAsks.slice(asked)).toEqual(Array(4).fill('tool-watchlist'))
      // still no report: the hint does not change
      expect(hint()).toBe(HINT_COPY.none)
      await arrive('tool-watchlist')
      expect(hint()).toBe(TOOL_HINT.open)
      await pass(FOCUS_ASK_BOUND_MS)
      expect(mockAsks.slice(asked)).toEqual(Array(4).fill('tool-watchlist'))
    })

    test('no focus reported within 1.5 s: the asks stop and the active pane’s overlay is asked (the safety net); the hint waits for it', async () => {
      await readyOnFour('p0')
      await focusPane('p3')
      await arrive('tool-watchlist')
      await press('tool-watchlist')
      const asked = mockAsks.length
      await away(null)
      await pass(FOCUS_ASK_BOUND_MS)
      expect(mockAsks.slice(asked)).toEqual([
        ...Array(BOUND_ASKS).fill('tool-watchlist'),
        'pane-overlay-p3',
      ])
      expect(hint()).toBe(HINT_COPY.none)
      await arrive('pane-overlay-p3')
      expect(hint()).toBe(gridHint({ top: false, bottom: true }))
      await pass(FOCUS_ASK_BOUND_MS)
      expect(mockAsks.slice(asked)).toHaveLength(BOUND_ASKS + 1)
    })

    test('a focus Android gave elsewhere and kept at the bound is left where it is: no safety net', async () => {
      await readyOnFour('p0')
      await focusPane('p3')
      await press('tool-watchlist')
      const asked = mockAsks.length
      await away(null)
      // the remote's first key with no view focused: Android's default, the top bar's symbol
      await arrive('topbar-symbol')
      await pass(FOCUS_ASK_BOUND_MS)
      expect(mockAsks.slice(asked)).toEqual(Array(BOUND_ASKS).fill('tool-watchlist'))
      expect(hint()).toBe(HINT_COPY.topBar)
    })

    test('a focus that went with the screen put back (a blur, no focus after it) counts as none: the ask goes on', async () => {
      await readyOnFour('p0')
      await focusPane('p3')
      await press('tool-watchlist')
      const asked = mockAsks.length
      await away(null)
      await report('tool-watchlist', 'focus')
      await report('tool-watchlist', 'blur')
      await pass(FOCUS_ASK_EVERY_MS)
      expect(mockAsks.slice(asked)).toEqual(['tool-watchlist', 'tool-watchlist'])
    })

    test('a pick gives the ask to the pane it went into, not to the row button; the view Android puts back is asked over (the leg pick on the TV)', async () => {
      chartSync = fakeChartSync({ epoch: 1 })
      await readyOnFour('p0')
      await focusPane('p1')
      await arrive('tool-optionchain')
      await press('tool-optionchain')
      const asked = mockAsks.length
      await away({ exchange: 'NFO', symbol: 'INFY30DEC261800CE' })
      expect(mockAsks.slice(asked)).toEqual(['pane-overlay-p1'])
      // the hint does not change before a focus report: not the grid's yet
      expect(hint()).toBe(HINT_COPY.none)
      // the pane takes it, then Android puts back the button it saved when the chain opened
      await report('pane-overlay-p1', 'focus')
      await report('tool-optionchain', 'focus')
      await pass(FOCUS_ASK_EVERY_MS)
      expect(mockAsks.slice(asked)).toEqual(['pane-overlay-p1', 'pane-overlay-p1'])
      await arrive('pane-overlay-p1')
      expect(hint()).toBe(gridHint({ top: true, bottom: false }))
      await pass(FOCUS_ASK_BOUND_MS)
      expect(mockAsks.slice(asked)).toEqual(['pane-overlay-p1', 'pane-overlay-p1'])
      expect(screen.getByTestId('tool-optionchain').props.hasTVPreferredFocus).toBeFalsy()
    })

    test('a symbol picked in the search opened from the pane menu goes into that pane, which is asked for the focus in the grid', async () => {
      await readyOnFour('p0')
      await focusPane('p2')
      await press('pane-overlay-p2')
      await press('pane-entered-p2')
      await press('pane-menu-symbol')
      expect(mockRouter.push).toHaveBeenLastCalledWith('/search?pane=p2')
      await pass(MENU_CLOSE_WAIT_MS)
      const inside = screen.getByTestId('pane-entered-p2')
      const asked = mockAsks.length
      await setFocus(false)
      await act(async () =>
        useGridStore.getState().setPick({ exchange: 'NSE', symbol: 'RELIANCE' }, 'p2'),
      )
      await setFocus(true)
      // the grid again, the pane asked as it is: its one view, entered as it was asked, then in
      // the grid (the remote left the pane), never made again
      expect(overlayIds()).toHaveLength(4)
      expect(screen.getByTestId('pane-overlay-p2')).toBe(inside)
      expect(mockAsks.slice(asked).length).toBeGreaterThan(0)
      expect(
        mockAsks.slice(asked).filter((id) => id !== 'pane-entered-p2' && id !== 'pane-overlay-p2'),
      ).toEqual([])
      expect(hint()).toBe(HINT_COPY.none)
      await arrive('pane-overlay-p2')
      expect(hint()).toBe(gridHint({ top: false, bottom: true }))
    })

    test('the remote moving on from the asked place ends the ask: a key after the place had the focus, or Back', async () => {
      await readyOnFour('p0')
      await focusPane('p3')
      await press('tool-watchlist')
      let asked = mockAsks.length
      await away(null)
      // Watchlist takes it, and Right moves on to Option chain before the next look
      await report('tool-watchlist', 'focus')
      await keyDown('right')
      await report('tool-optionchain', 'focus')
      await pass(FOCUS_ASK_BOUND_MS)
      expect(mockAsks.slice(asked)).toEqual(['tool-watchlist'])
      expect(hint()).toBe(TOOL_HINT.open)
      // again, and Back from Watchlist to the pane: Back's own place, not Watchlist again
      await pass(SEARCH_OPEN_GUARD_MS)
      await press('tool-watchlist')
      asked = mockAsks.length
      await away(null)
      await report('tool-watchlist', 'focus')
      expect(await pressBack()).toBe(true)
      await pass(FOCUS_ASK_BOUND_MS)
      expect(mockAsks.slice(asked)).toEqual(['tool-watchlist'])
    })

    test('a page that cannot be shown when the chart comes back: Reload is asked, as it is', async () => {
      await readyOnFour('p0')
      await focusPane('p3')
      await press('tool-watchlist')
      await setFocus(false)
      expectLog('warn', /\[chart\] the chart was closed to free memory: built again$/)
      await act(async () => host().onGone())
      await pass(20)
      await load()
      await ready({ ...READY, panes: FOUR, active: 'p0' })
      await act(async () => host().onGone())
      await pass(20)
      const asked = mockAsks.length
      await setFocus(true)
      expect(screen.getByTestId('chart-failed')).toBeTruthy()
      expect(mockAsks.slice(asked)).toEqual(['chart-reload'])
      await arrive('chart-reload')
      expect(hint()).toBe(HINT_COPY.failed)
    })
  })
})

/**
 * Chart sync as the app group runs it (the real controller), over a server that sends no
 * answer to a read: over the copy an open fetched an hour ago (`stored`), or on a TV that has
 * never fetched one (the first open after sign-in).
 */
async function silentChartSync(o: { stored: boolean }) {
  const pid = 'p0123456789ab'
  const storage = profileStorage(memoryKV(), pid)
  const files = testFiles()
  const at = T0 - 3_600_000
  if (o.stored) {
    const doc = ChartSetupSchema.parse(fixture.data)
    const etag = '"cs1-00000000000000000000000000000001"'
    await createChartSyncStore({ storage, files, pid }).writeCopy(JSON.stringify(fixture.data), {
      ...freshRecord(ORIGIN),
      etag,
      storeId: doc.store_id,
      revision: doc.revision,
      savedAt: doc.saved_at,
      fetchedAt: at,
      applied: {
        etag,
        storeId: doc.store_id,
        revision: doc.revision,
        at,
        setup: {
          settings: null,
          customIds: {},
          modules: { indicators: [], openscript: [] },
        },
      },
      epoch: 1,
      lastResult: 'ok',
    })
  }
  const profile: ServerProfile = {
    id: pid,
    restOrigin: ORIGIN,
    wsUrl: null,
    feedMode: 'polling',
    httpWarningAcked: true,
    serverVersion: '2.0.3.9',
    broker: 'zerodha',
    createdAt: at,
    lastFeedRetryAt: null,
    auth: {
      deviceName: DEVICE_NAME,
      deviceId: 'grant-1',
      scopes: ['read:market', 'read:charts'],
      endpoints: {
        ...endpointsFor(ORIGIN),
        chartSync: {
          version: 1,
          state: `${ORIGIN}/chart-sync/api/state`,
          modules: `${ORIGIN}/chart-sync/api/modules/`,
          instrument: `${ORIGIN}/chart-sync/api/instrument`,
        },
      },
      signedInAt: at,
    },
  }
  const reads: string[] = []
  /** A read that is sent and never answered. */
  const silent = (): XhrLike => ({
    open: (_m: string, url: string) => reads.push(url),
    setRequestHeader: () => {},
    getResponseHeader: () => null,
    send: () => {},
    abort: () => {},
    readyState: 0,
    status: 0,
    responseText: '',
    responseType: '',
    withCredentials: false,
    timeout: 0,
    onreadystatechange: null,
    onprogress: null,
    onload: null,
    onerror: null,
    ontimeout: null,
    onabort: null,
  })
  const sync = createChartSyncController({
    profile: () => profile,
    storage,
    platform: { files, xhr: silent, os: 'android' },
    bearer: {
      token: async () => 'token-1',
      rejected: async () => 'token-1',
      accepted: () => {},
    },
    canSend: () => true,
    onBan: () => {},
    now: () => Date.now(),
    monotonicNow: () => 0,
  })
  return { sync, reads }
}

describe('app opens, Sync now and a lost renderer: the TV keeps its changes (task 10, Review Focus 4; rulings M2-R12, M2-R13)', () => {
  /** The grid's workspace as the page sends it after a TV change: INFY at 15m in one pane. */
  const SNAP = {
    layout: { rows: 1, columns: 1, slots: [{ paneId: 'p0', row: 0, column: 0 }] },
    panes: [{ id: 'p0', symbol: 'INFY', exchange: 'NSE', interval: '15m' }],
    activePaneId: 'p0',
    sync: {},
  }
  const INFY = { ...PANE, symbol: 'INFY', exchange: 'NSE', interval: '15m' }
  const CHANGED = 'Chart setup changed on OpenAlgo web. Select Sync now to see it.'
  const inits = () => pushes(GRID_TOPICS.init) as GridInit[]
  /** The TV's desk as this profile keeps it, or null. */
  async function deskOf(): Promise<Record<string, unknown> | null> {
    const s = seed as Seed
    const raw = await s.platform.kv.get(`oa.${s.profile.id}.${TV_DESK_NAME}`)
    return raw === null ? null : (JSON.parse(raw) as Record<string, unknown>)
  }
  /** The app opened again: a new app group over the same storage and sign-in, the chart again. */
  async function reopen(sync: FakeChartSync | null) {
    await view?.unmount()
    if (services) disposeServices(services)
    mockDom.host = null
    const s = seed as Seed
    services = createServices(s.profile, { ...s.platform, onSignedOut: () => {} })
    const started = services.lifecycle.coldStart()
    await pass(10)
    await started
    chartSync = sync
    await open()
  }
  /** The chart over the web's setup, ready, and a TV change the page has sent its snapshot of. */
  async function changedOnTheTv() {
    chartSync = fakeChartSync({ epoch: 1 })
    chartSync.answer = fakePrepared(GRID, 1)
    await setup()
    await open()
    await load()
    await ready()
    await event({ name: 'pane', pane: INFY })
    await event({ name: 'snapshot', workspace: SNAP })
    await settle()
  }

  test('an epoch bump while the chart shows, with nothing changed on the TV, remounts the page with source web and no snapshot', async () => {
    chartSync = fakeChartSync({ epoch: 1 })
    chartSync.answer = fakePrepared(GRID, 1)
    await setup()
    await open()
    await load()
    await ready()
    chartSync.answer = fakePrepared(GRID, 2)
    await act(async () => chartSync?.set({ epoch: 2 }))
    await settle()
    expect(mockDom.mounts).toBe(2)
    await load()
    expect(inits()).toEqual([
      expect.objectContaining({
        source: 'web',
        workspace: GRID.workspace,
        setup: fakeSetup({ epoch: 2 }),
      }),
    ])
    expect(await deskOf()).toBeNull()
    // the page shows the web's setup: none of the TV's changes are on screen
    expect(chartSync.tvClears).toBeGreaterThan(0)
    expect(chartSync.tvChanges).toBe(0)
  })

  test('a TV change is kept on this TV: an epoch bump (an app open) and an app opened again build the page from it, source tv', async () => {
    await changedOnTheTv()
    // the snapshot is the TV's change, made over the web setup the page was built from
    expect(chartSync?.tvBases.at(-1)).toEqual(fakeBase(7))
    expect(await deskOf()).toEqual({
      v: 1,
      signIn: seed?.profile.auth.signedInAt,
      base: fakeBase(7),
      workspace: SNAP,
      layout: 'web',
    })
    // never sent to OpenAlgo
    expect(
      seed?.fake.fetch.calls.some((c) => JSON.stringify(c.body ?? null).includes('INFY')),
    ).toBe(false)

    // an app open applies the web's setup: the page is built again, from the TV's desk
    if (!chartSync) throw new Error('chart sync')
    chartSync.answer = fakePrepared(GRID, 2)
    await act(async () => chartSync?.set({ epoch: 2 }))
    await settle()
    expect(mockDom.mounts).toBe(2)
    await load()
    expect(inits()).toEqual([
      {
        intervals: ['1m', '3m', '1h', 'D'],
        calendars: expect.any(Object),
        polling: true,
        source: 'tv',
        workspace: SNAP,
        // the web's settings, drawings and studies still come with it
        settings: GRID.settings,
        drawings: GRID.drawings,
        fallback: NIFTY,
        setup: fakeSetup({ epoch: 2 }),
        gridLines: null,
      },
    ])
    // chart sync is told the grid shows the TV's changes, made over that base
    expect(chartSync.tvBases.at(-1)).toEqual(fakeBase(7))

    // the app opened again (a cold start): the same
    await reopen(fakeChartSync({ epoch: 2 }))
    if (!chartSync) throw new Error('chart sync')
    chartSync.answer = fakePrepared(GRID, 2)
    await settle()
    await load()
    expect(inits()).toEqual([expect.objectContaining({ source: 'tv', workspace: SNAP })])
    expect(chartSync.tvBases.at(-1)).toEqual(fakeBase(7))
  })

  test('an expired future the TV kept is shown as its index when the app opens again (contributor, 10 Dec)', async () => {
    const FUT = { id: 'p0', symbol: 'NIFTY27OCT22FUT', exchange: 'NFO', interval: '15m' }
    chartSync = fakeChartSync({ epoch: 1 })
    chartSync.answer = fakePrepared(GRID, 1)
    await setup()
    await open()
    await load()
    await ready()
    await event({ name: 'pane', pane: { ...PANE, ...FUT } })
    await event({ name: 'snapshot', workspace: { ...SNAP, panes: [FUT] } })
    await settle()
    // kept as the page sent it: the TV's desk is the TV's own record
    expect((await deskOf())?.workspace).toEqual({ ...SNAP, panes: [FUT] })

    await reopen(fakeChartSync({ epoch: 1 }))
    if (!chartSync) throw new Error('chart sync')
    chartSync.answer = fakePrepared(GRID, 1)
    await settle()
    await load()
    expect(inits()).toEqual([
      expect.objectContaining({
        source: 'tv',
        workspace: { ...SNAP, panes: [{ ...FUT, symbol: 'NIFTY', exchange: 'NSE_INDEX' }] },
      }),
    ])
  })

  test("a lost renderer reloads with source tv and the last snapshot; a second loss within 60 s shows 'The chart was closed to free memory.' and Reload", async () => {
    await changedOnTheTv()
    // the TV's storage is failing: the page made again in this epoch still has the snapshot
    const s = seed as Seed
    const get = s.platform.kv.get.bind(s.platform.kv)
    jest
      .spyOn(s.platform.kv, 'get')
      .mockImplementation((key) =>
        key.endsWith(TV_DESK_NAME) ? Promise.reject(new Error('disk')) : get(key),
      )
    const unread = expectLog('warn', /\[chart\] the TV's chart could not be read/)
    const rebuilt = expectLog('warn', /\[chart\] the chart was closed to free memory: built again$/)
    expect(GONE_RELOAD_MS).toBe(60_000)
    await act(async () => host().onGone())
    await settle()
    expect(rebuilt).toHaveLength(1)
    expect(mockDom.mounts).toBe(2)
    await load()
    expect(inits()).toEqual([expect.objectContaining({ source: 'tv', workspace: SNAP })])
    expect(unread).toHaveLength(0)
    await ready()
    await pass(GONE_RELOAD_MS - 1_000)
    await act(async () => host().onGone())
    await settle()
    expect(text('chart-failed')).toBe('The chart was closed to free memory.')
    expect(GONE_COPY).toBe('The chart was closed to free memory.')
    expect(screen.getByTestId('chart-reload').props.hasTVPreferredFocus).toBe(true)
    expect(mockDom.mounts).toBe(2)
    // Reload: the page again, with the TV's changes
    await press('chart-reload')
    expect(mockDom.mounts).toBe(3)
    await load()
    expect(inits()).toEqual([expect.objectContaining({ source: 'tv', workspace: SNAP })])
    await ready()
    // a loss a minute after the last one is built again at once
    await pass(GONE_RELOAD_MS)
    await act(async () => host().onGone())
    await settle()
    expect(rebuilt).toHaveLength(2)
    expect(mockDom.mounts).toBe(4)
    // a new epoch drops what the page kept: the web's setup (the TV's storage still failing)
    if (!chartSync) throw new Error('chart sync')
    chartSync.answer = fakePrepared(GRID, 2)
    await act(async () => chartSync?.set({ epoch: 2 }))
    await settle()
    await load()
    expect(inits()).toEqual([expect.objectContaining({ source: 'web', workspace: GRID.workspace })])
    expect(unread.length).toBeGreaterThan(0)
  })

  test('a newer web revision says so over the chart with Sync now, and the TV keeps its changes; Sync now replaces them with the web setup', async () => {
    await changedOnTheTv()
    // the web saved a newer setup while the TV was off: the app opens on the TV's desk
    const sync = fakeChartSync({ epoch: 2, status: { kind: 'changed' } })
    sync.answer = fakePrepared(GRID, 2)
    await reopen(sync)
    await load()
    expect(inits()).toEqual([expect.objectContaining({ source: 'tv', workspace: SNAP })])
    await ready({ ...READY, panes: [INFY] })
    expect(text('chart-sync-text')).toBe(CHANGED)
    expect(text('chart-sync-now')).toBe('Sync now')
    expect(await deskOf()).toMatchObject({ workspace: SNAP })

    // Sync now: the TV's desk goes, then the web's setup is loaded and the page built again
    const mounts = mockDom.mounts
    let release = () => {}
    sync.syncNow = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve
        }),
    )
    await press('chart-sync-now')
    expect(sync.syncNow).toHaveBeenCalledTimes(1)
    expect(sync.tvClears).toBeGreaterThan(0)
    // until chart sync has the web's setup, the desk stays (fix round 1, finding 2)
    expect(await deskOf()).toMatchObject({ workspace: SNAP })
    await act(async () => {
      sync.answer = fakePrepared(GRID, 3)
      sync.set({ epoch: 3, status: { kind: 'synced', asOf: null } })
    })
    // applied: the desk goes before the page built for it reads it
    expect(await deskOf()).toBeNull()
    await act(async () => release())
    await settle()
    // one new page, under the epoch chart sync moved to
    expect(mockDom.mounts).toBe(mounts + 1)
    await load()
    expect(inits()).toEqual([
      expect.objectContaining({
        source: 'web',
        workspace: GRID.workspace,
        setup: fakeSetup({ epoch: 3 }),
      }),
    ])
    // a snapshot the old page sent as it went is not kept
    expect(await deskOf()).toBeNull()
  })

  /** The host lays the chart area out; the page lays out `cells` on a page twice its size. */
  async function laidOut(cells: CellRect[]) {
    await fireEvent(screen.getByTestId('chart-area'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 864, height: 442 } },
    })
    await event({ name: 'layout', cells, maximized: null, viewport: { w: 1728, h: 884 } })
  }
  const ONE: CellRect[] = [{ id: 'p0', x: 0, y: 0, w: 1728, h: 884 }]
  const TWO: CellRect[] = [
    { id: 'p0', x: 0, y: 0, w: 862, h: 884 },
    { id: 'p1', x: 866, y: 0, w: 862, h: 884 },
  ]

  /** The pane menu of p0 (laid out), and its Sync now; the menu closes. */
  async function paneMenuSyncNow() {
    await fireEvent(screen.getByTestId('pane-overlay-p0'), 'focus')
    await settle()
    await press('pane-overlay-p0')
    await press('pane-entered-p0')
    await press('pane-menu-sync')
    await pass(MENU_CLOSE_WAIT_MS)
  }
  /** The web's charts are on the TV: chart sync gives a page built now its panes. */
  const WEB_CHARTS = { drawingsLeftOnWeb: 0, skippedModules: [], panesOnWeb: 1, panesShown: 1 }
  const SNAP2 = { ...SNAP, panes: [{ ...SNAP.panes[0], symbol: 'TCS' }] }
  const SNAP3 = { ...SNAP, panes: [{ ...SNAP.panes[0], symbol: 'SBIN' }] }

  test("Sync now with nothing new to apply (the epoch does not move) builds a changed page again over the web's charts the TV has", async () => {
    listenRemote()
    await changedOnTheTv()
    const sync = chartSync as FakeChartSync
    await act(async () => sync.set({ report: WEB_CHARTS }))
    await laidOut(ONE)
    await paneMenuSyncNow()
    expect(await deskOf()).toBeNull()
    expect(mockDom.mounts).toBe(2)
    await load()
    expect(inits()).toEqual([expect.objectContaining({ source: 'web' })])
  })

  test('Sync now that brings nothing new (nothing saved on the web; the epoch does not move) leaves an unchanged chart as it is, and the TV keeps the changes made after it (fix round 1, finding 1)', async () => {
    listenRemote()
    chartSync = fakeChartSync({ epoch: 1, status: { kind: 'empty' } })
    // revision 0: no workspace, so the chart opens on its fallback
    chartSync.answer = fakePrepared(
      {
        ...GRID,
        workspace: null,
        settings: {},
        drawings: {},
        report: { panesOnWeb: 0, panesShown: 0, drawingsLeftOnWeb: 0 },
      },
      1,
    )
    await setup()
    await open()
    await load()
    expect(inits()).toEqual([expect.objectContaining({ source: 'none', fallback: NIFTY })])
    await ready()
    await laidOut(ONE)
    await paneMenuSyncNow()
    // the epoch did not move and the chart showed no change of the TV's: nothing is built again
    expect(mockDom.mounts).toBe(1)
    expect(await deskOf()).toBeNull()
    // then the TV changes it: a layout, and the grid as the page sends it
    await press('top-layout')
    await press('layout-1x1')
    await event({
      name: 'layout',
      cells: ONE.map((c) => ({ ...c })),
      maximized: null,
      viewport: { w: 1728, h: 884 },
    })
    await settle()
    expect(useGridStore.getState().tvLayout).toBe('1x1')
    expect(chartSync.tvChanges).toBeGreaterThan(0)
    await event({ name: 'snapshot', workspace: SNAP })
    // kept on this TV: the next app open builds the chart from it
    expect(await deskOf()).toMatchObject({ layout: '1x1', workspace: SNAP })
  })

  test.each([
    ['chart sync is gone from the server (off)', { kind: 'off' }],
    ['the web sent a setup this app is too old for (update_app)', { kind: 'update_app' }],
  ] as const)(
    'Sync now that ends with no web setup to build from, %s, keeps the TV desk and the chart as they are (fix round 1, finding 2)',
    async (_, end) => {
      listenRemote()
      await changedOnTheTv()
      const sync = chartSync as FakeChartSync
      await laidOut(ONE)
      const mounts = mockDom.mounts
      let release = () => {}
      sync.syncNow = jest.fn(
        () =>
          new Promise<void>((resolve) => {
            release = resolve
          }),
      )
      await paneMenuSyncNow()
      expect(sync.syncNow).toHaveBeenCalledTimes(1)
      // chart sync is still at it: the desk stays; a change made meanwhile is held, not yet said
      const marks = sync.tvChanges
      await event({ name: 'snapshot', workspace: SNAP2 })
      expect(sync.tvChanges).toBe(marks)
      expect(await deskOf()).toMatchObject({ workspace: SNAP })
      await act(async () => {
        sync.set({ status: end })
        release()
      })
      await settle()
      // nothing to build the chart from: it stays as it is, with the TV's changes, kept
      expect(mockDom.mounts).toBe(mounts)
      expect(await deskOf()).toMatchObject({ base: fakeBase(7), workspace: SNAP2 })
      expect(sync.tvBases.at(-1)).toEqual(fakeBase(7))
      // and the next change is kept as before
      await event({ name: 'snapshot', workspace: SNAP3 })
      expect(await deskOf()).toMatchObject({ workspace: SNAP3 })
    },
  )

  test('waiting (OpenAlgo not reached, no copy on the TV): a Sync now that again gets no answer keeps the TV desk and the chart; changes made meanwhile are kept (fix round 1, finding 2)', async () => {
    await setup()
    const { sync, reads } = await silentChartSync({ stored: false })
    const gaveUp = expectLog('info', /\[http\] chartsync\.state timeout \d+ms$/)
    try {
      sync.open('cold')
      view = await render(tree(sync))
      await pass(10)
      await pass(OPEN_WAIT_MS)
      await load()
      expect(inits()).toEqual([expect.objectContaining({ source: 'none' })])
      await ready()
      await pass(FETCH_IDLE_MS)
      expect(gaveUp).toHaveLength(1)
      expect(sync.getState().status).toEqual({ kind: 'waiting', failed: true })
      // the TV's change over the fallback, kept
      await event({ name: 'pane', pane: INFY })
      await event({ name: 'snapshot', workspace: SNAP })
      await settle()
      expect(await deskOf()).toMatchObject({ workspace: SNAP, base: { revision: 0 } })
      const mounts = mockDom.mounts
      // the sync line's Sync now: OpenAlgo still gives no answer
      await press('chart-sync-now')
      expect(reads).toHaveLength(2)
      await event({ name: 'snapshot', workspace: SNAP2 })
      expect(await deskOf()).toMatchObject({ workspace: SNAP })
      await pass(FETCH_IDLE_MS)
      await settle()
      expect(gaveUp).toHaveLength(2)
      expect(sync.getState().status).toEqual({ kind: 'waiting', failed: true })
      // the chart stays as it is, its changes kept and said again
      expect(mockDom.mounts).toBe(mounts)
      expect(await deskOf()).toMatchObject({ workspace: SNAP2 })
      expect(sync.getState().tv).toEqual({ revision: 0, storeId: null, at: null })
      await event({ name: 'snapshot', workspace: SNAP3 })
      expect(await deskOf()).toMatchObject({ workspace: SNAP3 })
    } finally {
      sync.dispose()
    }
  })

  test('a TV that synced before: Sync now keeps the desk while its read is out, lets it go as the web setup is applied and builds the chart over it; a change made then is kept (fix round 1, finding 2)', async () => {
    await setup()
    const { sync, reads } = await silentChartSync({ stored: true })
    const applied = expectLog('info', /\[chartsync\] applied revision 42 at epoch \d+$/)
    const gaveUp = expectLog('info', /\[http\] chartsync\.state timeout \d+ms$/)
    try {
      sync.open('cold')
      view = await render(tree(sync))
      await pass(10)
      await pass(OPEN_WAIT_MS)
      expect(applied).toHaveLength(1)
      await settle()
      await load()
      await ready()
      await pass(FETCH_IDLE_MS)
      expect(gaveUp).toHaveLength(1)
      // the TV's change over the web setup, kept
      await event({ name: 'pane', pane: INFY })
      await event({ name: 'snapshot', workspace: SNAP })
      await settle()
      expect(await deskOf()).toMatchObject({ workspace: SNAP, base: { revision: 42 } })
      const mounts = mockDom.mounts
      await press('chart-sync-now')
      expect(reads).toHaveLength(2)
      // the read is out: the desk stays, and so does the chart
      expect(await deskOf()).toMatchObject({ workspace: SNAP })
      expect(mockDom.mounts).toBe(mounts)
      // at 3 s the copy on the TV is applied: the desk goes, and the chart is built over it
      await pass(OPEN_WAIT_MS)
      expect(applied).toHaveLength(2)
      expect(await deskOf()).toBeNull()
      await settle()
      expect(mockDom.mounts).toBe(mounts + 1)
      await load()
      expect(inits()).toEqual([expect.objectContaining({ source: 'web' })])
      await ready()
      // a change on the new chart while Sync now's read is still out is the TV's new desk
      await event({ name: 'snapshot', workspace: SNAP2 })
      await pass(FETCH_IDLE_MS)
      await settle()
      expect(gaveUp).toHaveLength(2)
      expect(mockDom.mounts).toBe(mounts + 1)
      expect(await deskOf()).toMatchObject({ workspace: SNAP2, base: { revision: 42 } })
    } finally {
      sync.dispose()
    }
  })

  // Task 11b (the owner's TV, 2026-12-01 22:11 IST): p0 was CRUDEOIL, picked on the TV; 2 x 2 kept
  // it, and Web layout then built the chart from the web's setup and dropped it, as Sync now does.
  // Only Sync now replaces the TV's chart choices: a layout pick changes the arrangement alone.
  describe("a layout pick keeps the TV's chart choices; only Sync now replaces them (task 11b)", () => {
    const CRUDE = { id: 'p0', symbol: 'CRUDEOIL18DEC26FUT', exchange: 'MCX', interval: '15m' }
    const slot = (paneId: string, row: number, column: number) => ({
      paneId,
      row,
      column,
      rowSpan: 1,
      columnSpan: 1,
    })
    /** The page's grid after the TV changed p0 to CRUDEOIL over the web's two panes. */
    const CRUDE_TWO = {
      layout: {
        rows: 1,
        columns: 2,
        slots: [slot('p0', 0, 0), slot('p1', 0, 1)],
        rowWeights: [1],
        columnWeights: [1, 1],
      },
      panes: [CRUDE, { id: 'p1', symbol: 'INFY', exchange: 'NSE', interval: '15m' }],
      activePaneId: 'p0',
      sync: { crosshair: true, viewport: true, symbol: false, interval: false },
    }
    /** ...and then 2 x 2, filled with BANKNIFTY and the SENSEX. */
    const CRUDE_FOUR = {
      ...CRUDE_TWO,
      layout: {
        rows: 2,
        columns: 2,
        preset: '2x2',
        slots: [slot('p0', 0, 0), slot('p1', 0, 1), slot('p2', 1, 0), slot('p3', 1, 1)],
        rowWeights: [1, 1],
        columnWeights: [1, 1],
      },
      panes: [
        ...CRUDE_TWO.panes,
        { id: 'p2', symbol: 'BANKNIFTY', exchange: 'NSE_INDEX', interval: '15m' },
        { id: 'p3', symbol: 'SENSEX', exchange: 'BSE_INDEX', interval: '15m' },
      ],
    }
    const FOUR_CELLS: CellRect[] = [
      { id: 'p0', x: 0, y: 0, w: 862, h: 440 },
      { id: 'p1', x: 866, y: 0, w: 862, h: 440 },
      { id: 'p2', x: 0, y: 444, w: 862, h: 440 },
      { id: 'p3', x: 866, y: 444, w: 862, h: 440 },
    ]
    const symbols = (w: unknown) =>
      ((w as { panes: Array<{ symbol: string }> }).panes ?? []).map((p) => p.symbol)

    /** The web's two panes on screen, and the TV's CRUDEOIL in p0, kept. */
    async function crudeOnTheTv() {
      listenRemote()
      chartSync = fakeChartSync({ epoch: 1 })
      chartSync.answer = fakePrepared(GRID, 1)
      await setup()
      await open()
      await load()
      expect(symbols(GRID.workspace)).toEqual(['NIFTY', 'INFY'])
      await ready({
        ...READY,
        panes: [
          { ...PANE, ...CRUDE },
          { ...INFY, id: 'p1' },
        ],
        active: 'p0',
      })
      await laidOut(TWO)
      await event({ name: 'snapshot', workspace: CRUDE_TWO })
      expect(await deskOf()).toMatchObject({ layout: 'web', workspace: CRUDE_TWO })
    }
    /** Layout, then Web layout: the page is asked for its grid now, and answers with `ws`. */
    async function webLayout(ws: Record<string, unknown>, hidden?: unknown[]) {
      await press('top-layout')
      await press('layout-web')
      expect(commands().at(-1)).toEqual({ op: 'snapshot' })
      await event({
        name: 'snapshot',
        workspace: ws as never,
        ...(hidden ? { hidden } : {}),
      } as never)
      await settle()
    }
    const commands = () => pushes(GRID_TOPICS.command, everything)

    test('with a TV desk whose p0 differs from the web, picking Web layout keeps p0', async () => {
      await crudeOnTheTv()
      await press('top-layout')
      await press('layout-1x1')
      await event({ name: 'layout', cells: ONE, maximized: null, viewport: { w: 1728, h: 884 } })
      await settle()
      await event({
        name: 'snapshot',
        workspace: {
          ...CRUDE_TWO,
          panes: [CRUDE],
          layout: {
            ...CRUDE_TWO.layout,
            rows: 1,
            columns: 1,
            slots: [slot('p0', 0, 0)],
            columnWeights: [1],
          },
        },
        hidden: [CRUDE_TWO.panes[1]],
      } as never)
      expect(await deskOf()).toMatchObject({ layout: '1x1', hidden: [CRUDE_TWO.panes[1]] })
      await webLayout(
        {
          ...CRUDE_TWO,
          panes: [CRUDE],
          layout: {
            ...CRUDE_TWO.layout,
            rows: 1,
            columns: 1,
            slots: [slot('p0', 0, 0)],
            columnWeights: [1],
          },
        },
        [CRUDE_TWO.panes[1]],
      )
      // the web's arrangement (two side by side), p0 still the TV's CRUDEOIL, INFY back beside it
      const desk = await deskOf()
      expect(desk).toMatchObject({ layout: 'web', base: fakeBase(7) })
      expect(symbols(desk?.workspace)).toEqual(['CRUDEOIL18DEC26FUT', 'INFY'])
      expect((desk?.workspace as { layout: unknown } | undefined)?.layout).toMatchObject({
        rows: 1,
        columns: 2,
        slots: [
          expect.objectContaining({ paneId: 'p0' }),
          expect.objectContaining({ paneId: 'p1' }),
        ],
      })
      expect(desk?.hidden).toBeUndefined()
      expect(mockDom.mounts).toBe(2)
      await load()
      expect(inits()).toEqual([
        expect.objectContaining({ source: 'tv', workspace: desk?.workspace }),
      ])
      expect(symbols(inits()[0]?.workspace)).toEqual(['CRUDEOIL18DEC26FUT', 'INFY'])
      expect(useGridStore.getState().tvLayout).toBe('web')
      // still the TV's change, made over the same web setup
      expect(chartSync?.tvBases.at(-1)).toEqual(fakeBase(7))
    })

    test('2 x 2 then Web layout keeps p0, and keeps the two panes the web layout has no room for', async () => {
      await crudeOnTheTv()
      await press('top-layout')
      await press('layout-2x2')
      await event({
        name: 'layout',
        cells: FOUR_CELLS,
        maximized: null,
        viewport: { w: 1728, h: 884 },
      })
      await settle()
      expect(useGridStore.getState().tvLayout).toBe('2x2')
      await webLayout(CRUDE_FOUR)
      const desk = await deskOf()
      expect(desk).toMatchObject({ layout: 'web' })
      expect(symbols(desk?.workspace)).toEqual(['CRUDEOIL18DEC26FUT', 'INFY'])
      expect(((desk?.hidden ?? []) as Array<{ symbol: string }>).map((p) => p.symbol)).toEqual([
        'BANKNIFTY',
        'SENSEX',
      ])
      await load()
      expect(inits()).toEqual([
        expect.objectContaining({ source: 'tv', hidden: desk?.hidden, workspace: desk?.workspace }),
      ])
    })

    test("Sync now still replaces p0 with the web's", async () => {
      await crudeOnTheTv()
      await press('top-layout')
      await press('layout-2x2')
      await event({
        name: 'layout',
        cells: FOUR_CELLS,
        maximized: null,
        viewport: { w: 1728, h: 884 },
      })
      await settle()
      await webLayout(CRUDE_FOUR)
      await load()
      await ready({
        ...READY,
        panes: [
          { ...PANE, ...CRUDE },
          { ...INFY, id: 'p1' },
        ],
        active: 'p0',
      })
      await laidOut(TWO)
      const sync = chartSync as FakeChartSync
      await act(async () => sync.set({ report: WEB_CHARTS }))
      await paneMenuSyncNow()
      expect(await deskOf()).toBeNull()
      expect(mockDom.mounts).toBe(3)
      await load()
      expect(inits()).toEqual([
        expect.objectContaining({ source: 'web', workspace: GRID.workspace }),
      ])
      expect(inits()[0]).not.toHaveProperty('hidden')
      expect(symbols(inits()[0]?.workspace)).toEqual(['NIFTY', 'INFY'])
    })

    test('a page that never answers the snapshot ask: Web layout goes on after SNAPSHOT_FLUSH_MS with the last one it sent', async () => {
      await crudeOnTheTv()
      await press('top-layout')
      await press('layout-1x1')
      await event({ name: 'layout', cells: ONE, maximized: null, viewport: { w: 1728, h: 884 } })
      await settle()
      await press('top-layout')
      await press('layout-web')
      expect(mockDom.mounts).toBe(1)
      await pass(SNAPSHOT_FLUSH_MS)
      await settle()
      expect(mockDom.mounts).toBe(2)
      expect(symbols((await deskOf())?.workspace)).toEqual(['CRUDEOIL18DEC26FUT', 'INFY'])
    })
  })

  // Final review (task 10 carry): a chart that cannot be shown kept the screen on indefinitely,
  // overnight included, over "The chart didn't load.": the screensaver and sleep never came.
  test('a page that cannot be shown lets the screensaver run; Reload keeps the screen awake again while the chart loads and shows (final review)', async () => {
    await setup()
    await open()
    await load()
    expect(mockAwake.on).toEqual(new Set(['openalgo-tv-chart']))
    const timedOut = expectLog('warn', /\[chart\] the chart was not ready in 45 s$/)
    await pass(GRID_READY_TIMEOUT_MS)
    expect(timedOut).toHaveLength(1)
    expect(text('chart-failed')).toBe(TIMEOUT_COPY)
    await settle()
    expect(mockAwake.on).toEqual(new Set())
    await press('chart-reload')
    await settle()
    expect(mockAwake.on).toEqual(new Set(['openalgo-tv-chart']))
    await load()
    await ready()
    expect(mockAwake.on).toEqual(new Set(['openalgo-tv-chart']))
    // a second lost renderer within the minute: its sentence, and the screensaver may run
    await act(async () => host().onGone())
    await pass(20)
    await load()
    await ready()
    await act(async () => host().onGone())
    await pass(20)
    expect(text('chart-failed')).toBe(GONE_COPY)
    await settle()
    expect(mockAwake.on).toEqual(new Set())
  })

  test('the chart keeps the screen awake while it is in front and the app is active; Settings over it lets the screensaver run', async () => {
    await setup()
    await open()
    expect(KEEP_AWAKE_TAG).toBe('openalgo-tv-chart')
    expect(mockAwake.on).toEqual(new Set(['openalgo-tv-chart']))
    await setFocus(false)
    expect(mockAwake.on).toEqual(new Set())
    await setFocus(true)
    expect(mockAwake.on).toEqual(new Set(['openalgo-tv-chart']))
    await view?.unmount()
    await settle()
    expect(mockAwake.on).toEqual(new Set())
    expect(mockAwake.calls).toEqual([
      'on:openalgo-tv-chart',
      'off:openalgo-tv-chart',
      'on:openalgo-tv-chart',
      'off:openalgo-tv-chart',
    ])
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
