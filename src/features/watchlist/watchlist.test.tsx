// The watchlist (Milestone 3, task 4; TV design 5.2; Review Focus 2, 3, 4 and 5): the web's lists
// as tabs, the shown list as live tiles three to a row, windowed a row at a time, each newly mounted
// row seeded by one `multiquotes` read, the shown list switched once the focus rests on a tab, and OK
// on a tile opening that symbol in the chart's active pane. It runs over the real services container
// (its feed, polling and tick store) on a fake OpenAlgo and a fake socket; the lists come from the
// screens' fake, which the test drives by hand. Every case pins the clock (Global Constraints).
// Milestone 3, task 6: the market depth panel beside the tiles (Review Focus 3 and 4), and the
// fixes carried from task 4's review. The fake OpenAlgo answers the chart's calendar reads (the
// panel's "Market closed") and the depth read.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native'
import { type ComponentProps, Profiler, type ReactElement, StrictMode } from 'react'
import { AppState, BackHandler, StyleSheet, TVEventHandler } from 'react-native'
import { z } from 'zod'
import WatchlistRoute from '~/app/(app)/watchlist'
import { PREFS_DEFAULTS, usePrefs } from '~/core/config/prefs'
import type { PollConsumer } from '~/core/realtime/polling'
import type { SubRequest } from '~/core/realtime/subscriptions'
import { useConnection } from '~/core/services/connection'
import {
  createServices,
  disposeServices,
  type Services,
  ServicesProvider,
} from '~/core/services/services'
import {
  DEFAULT_LIST,
  type WatchItem,
  WatchlistsContext,
  type WatchlistsNote,
  type WatchlistsView,
  type WebList,
} from '~/core/watchlists/contract'
import { pickForChart } from '~/features/chart'
import { DEFAULT_TIMINGS, IST_OFFSET_MS } from '~/market/chart/calendar'
import { ThemeProvider } from '~/ui/theme'
import { dayText, densePill, focus, outline, tokens, type } from '~/ui/tokens'
import { windowInset } from '~/ui/tv/WindowedRows'
import { expectLog, keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import type { Route, ScriptedReply, ScriptedRequest } from '../../../test/helpers/fakeFetch'
import { AUTH_OK, type FakeSocket } from '../../../test/helpers/fakeSocket'
import { type FakeWatchlists, fakeWatchlists } from '../../../test/helpers/fakeWatchlists'
import { seedSignedIn } from '../../../test/helpers/signedIn'
import { DEPTH_COPY, tabsHint, WATCHLIST_COPY, WATCHLIST_HINT } from './copy'
import { DEPTH_MIDDLE, depthHalf, watchlistLayout } from './layout'
import * as model from './model'
import * as depthHook from './useDepthPanel'

jest.mock('~/features/chart', () => ({ pickForChart: jest.fn() }))

/** The router; `canGoBack` false is a cold start straight onto /watchlist, nothing beneath. */
const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
}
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
const mockAwake = { on: new Set<string>() }
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: async (tag: string) => {
    mockAwake.on.add(tag)
  },
  deactivateKeepAwake: async (tag: string) => {
    mockAwake.on.delete(tag)
  },
}))

/** Tuesday 2026-12-01 10:42:13 IST, NSE open (the plan's clock). */
const NOW = Date.UTC(2026, 11, 1, 5, 12, 13)
/** Tuesday 2026-12-01 18:00 IST, NSE closed. */
const EVENING = Date.UTC(2026, 11, 1, 12, 30)
/** Saturday 2026-12-05 11:00 IST. */
const SATURDAY = Date.UTC(2026, 11, 5, 5, 30)
/** Friday 2026-12-25 11:00 IST: NSE's holiday in the server's calendar, open by the fixed hours. */
const HOLIDAY = Date.UTC(2026, 11, 25, 5, 30)
const WS_URL = 'ws://192.168.1.6:8765'

const at = (exchange: string, symbol: string): WatchItem => ({ exchange, symbol })
const keyOf = (i: WatchItem) => `${i.exchange}:${i.symbol}`
const tileId = (i: WatchItem) => `wl-tile-${i.exchange}-${i.symbol}`
const RELIANCE = at('NSE', 'RELIANCE')
const HDFCBANK = at('NSE', 'HDFCBANK')
const INFY = at('NSE', 'INFY')
const TCS = at('NSE', 'TCS')
const ICICIBANK = at('NSE', 'ICICIBANK')
const SBIN = at('NSE', 'SBIN')
const ITC = at('NSE', 'ITC')
const AXISBANK = at('NSE', 'AXISBANK')
const KOTAKBANK = at('NSE', 'KOTAKBANK')
const CALL = at('NFO', 'NIFTY02DEC2626000CE')
const FUT = at('NFO', 'NIFTY29DEC26FUT')
const GOLD = at('MCX', 'GOLD05FEB27FUT')
const NIFTY = at('NSE_INDEX', 'NIFTY')
const CRUDE = at('MCX', 'CRUDEOIL19DEC26FUT')
const BTC = at('CRYPTO', 'BTCUSD')

const list = (id: string, name: string, items: WatchItem[]): WebList => ({ id, name, items })
const NIFTY50 = list('n50', 'Nifty 50', [RELIANCE, HDFCBANK, INFY, TCS, ICICIBANK, SBIN, ITC])
const BANKS = list('banks', 'Banks', [HDFCBANK, ICICIBANK, SBIN, AXISBANK, KOTAKBANK])
const FNO = list('fno', 'F&O', [CALL, FUT, GOLD])
const EMPTY = list('empty', 'Later', [])
/** `n` symbols S000, S001, ...: 250 of them are 84 rows (83 of three and one of one). */
const many = (n: number, from = 0): WatchItem[] =>
  Array.from({ length: n }, (_, i) => at('NSE', `S${String(from + i).padStart(3, '0')}`))
const BIG = list('big', 'All', many(250))

const web = (lists: WebList[], note: WatchlistsNote | null = null): WatchlistsView => ({
  kind: 'lists',
  source: 'web',
  lists,
  note,
})

type Snap = { ltp: number; prev_close: number; open: number; high: number; low: number }
/** What the snapshot says of a symbol: these four, else 100 over a previous close of 99. */
const SNAPS: Record<string, Snap> = {
  'NSE:RELIANCE': { ltp: 1285.6, prev_close: 1271.5, open: 1272, high: 1290, low: 1270 },
  'NSE:HDFCBANK': { ltp: 1742.1, prev_close: 1750, open: 1751, high: 1755, low: 1740 },
  'NSE:INFY': { ltp: 1563.25, prev_close: 1580, open: 1579, high: 1585, low: 1560 },
  'NSE:TCS': { ltp: 4021.8, prev_close: 4000, open: 4001, high: 4030, low: 3990 },
  'NSE_INDEX:NIFTY': {
    ltp: 24112.95,
    prev_close: 24012.1,
    open: 24050,
    high: 24150.5,
    low: 24001.25,
  },
}
const snap = (k: string): Snap =>
  SNAPS[k] ?? { ltp: 100, prev_close: 99, open: 99, high: 101, low: 98 }
type Sym = { symbol: string; exchange: string }
/** OpenAlgo's multiquotes: each symbol asked for, with its snapshot. */
const multiquotes = (req: ScriptedRequest): ScriptedReply => {
  const symbols = (req.body as { symbols: Sym[] }).symbols
  return {
    status: 200,
    body: {
      status: 'success',
      results: symbols.map((s) => ({ ...s, data: snap(`${s.exchange}:${s.symbol}`) })),
    },
  }
}

type Level = { price: number; quantity: number; orders?: number }
/** Five levels a side about `ltp`, best first: bids 100 to 500 and asks 400 to 80 (orders 1 to 5). */
const bookAbout = (ltp: number): { buy: Level[]; sell: Level[] } => ({
  buy: [0, 1, 2, 3, 4].map((i) => ({
    price: Math.round((ltp - 0.05 * (i + 1)) * 100) / 100,
    quantity: (i + 1) * 100,
    orders: i + 1,
  })),
  sell: [0, 1, 2, 3, 4].map((i) => ({
    price: Math.round((ltp + 0.05 * (i + 1)) * 100) / 100,
    quantity: (5 - i) * 80,
    orders: 5 - i,
  })),
})
/** Five levels of price 0 a side: what a broker pads a book with when it has none (S12). */
const ZERO_LEVELS: Level[] = Array.from({ length: 5 }, () => ({ price: 0, quantity: 0 }))
/** OpenAlgo's `/api/v1/depth` for a symbol: its snapshot's values and `book` (default: five a side). */
const depthReply =
  (book?: (k: string) => { buy: Level[]; sell: Level[] }): Route =>
  (req) => {
    const b = req.body as Sym
    const k = `${b.exchange}:${b.symbol}`
    const s = snap(k)
    const levels = book?.(k) ?? bookAbout(s.ltp)
    return {
      status: 200,
      body: {
        status: 'success',
        data: {
          ltp: s.ltp,
          open: s.open,
          high: s.high,
          low: s.low,
          prev_close: s.prev_close,
          volume: 1_000,
          totalbuyqty: 1_500,
          totalsellqty: 1_200,
          bids: levels.buy.map(({ price, quantity }) => ({ price, quantity })),
          asks: levels.sell.map(({ price, quantity }) => ({ price, quantity })),
        },
      },
    }
  }
/** After the close: every value 0, five price-0 levels a side. */
const ALL_ZERO: Route = () => ({
  status: 200,
  body: {
    status: 'success',
    data: {
      ltp: 0,
      open: 0,
      high: 0,
      low: 0,
      prev_close: 0,
      volume: 0,
      totalbuyqty: 0,
      totalsellqty: 0,
      bids: ZERO_LEVELS,
      asks: ZERO_LEVELS,
    },
  },
})
const success = (data: unknown): ScriptedReply => ({
  status: 200,
  body: { status: 'success', data },
})
const midnight = (d: string) => Date.parse(`${d}T00:00:00Z`) - IST_OFFSET_MS
/** The server's calendar reads, as the chart makes them: every exchange at its default hours, and
 * 2026-12-25 a trading holiday for NSE, BSE, NFO and BFO (the plan's holidays fixture). */
const CALENDAR_ROUTES: Record<string, Route> = {
  'POST /api/v1/intervals': success({ minutes: ['1m', '5m'], hours: ['1h'], days: ['D'] }),
  'POST /api/v1/market/holidays': (req) =>
    success(
      (req.body as { year: number }).year === 2026
        ? [
            {
              date: '2026-12-25',
              description: 'Christmas',
              holiday_type: 'TRADING_HOLIDAY',
              closed_exchanges: ['NSE', 'BSE', 'NFO', 'BFO'],
              open_exchanges: [],
            },
          ]
        : [],
    ),
  'POST /api/v1/market/timings': (req) => {
    const d = String((req.body as { date: string }).date)
    return success(
      DEFAULT_TIMINGS.map((r) => ({
        exchange: r.exchange,
        start_time: midnight(d) + r.start_offset,
        end_time: midnight(d) + r.end_offset,
      })),
    )
  },
}

let services: Services | null = null
let calls: ScriptedRequest[] = []
let sock: FakeSocket | null = null
let backs: Array<() => boolean | null | undefined> = []
let fake: FakeWatchlists
/** Each mode-2 quote acquired, as `EX:SYM`, in order. */
let acquired: string[] = []
/** The tiles' quotes (modes 1 and 2) held now, by key, with how many holds each. */
let held = new Map<string, number>()
/** The most quotes held at any moment. */
let mostHeld = 0
/** Each depth (mode 3) request acquired, in order. */
let depthAcquired: SubRequest[] = []
/** The depth subscriptions held now, by key. */
let depthHeld = new Map<string, number>()
/** The polling engine's depth consumers registered now, by key. */
let depthPolls: string[] = []
let wsOpen: ((url: string) => void) | null = null

const pass = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms)
  })
/** A request goes out and its reply lands (the read lane may wait a moment for its bucket). */
const answered = () => pass(1_000)

async function open(
  o: {
    view?: WatchlistsView
    shown?: string | null
    routes?: Record<string, Route>
    live?: boolean
    /** Under the app's ThemeProvider with this preference (else the theme context's dark). */
    theme?: 'light' | 'dark'
    /** Under React's StrictMode: every effect is cleaned up and set up again on mount. */
    strict?: boolean
  } = {},
) {
  const live = o.live ?? true
  const s = await seedSignedIn({
    routes: {
      'POST /api/v1/multiquotes': multiquotes,
      'POST /api/v1/depth': depthReply(),
      ...CALENDAR_ROUTES,
      ...o.routes,
    },
    ...(live ? { wsUrl: WS_URL } : {}),
  })
  calls = s.fake.fetch.calls
  const svc = createServices(s.profile, { ...s.platform, onSignedOut: () => {} })
  services = svc
  const started = svc.lifecycle.coldStart()
  await pass(10)
  await started
  if (live) {
    sock = s.ws.last()
    sock.serverOpen()
    sock.serverSend(AUTH_OK)
    await pass(0)
  }
  wsOpen = () => {
    sock = s.ws.last()
  }
  const acquire = svc.realtime.acquire
  jest.spyOn(svc.realtime, 'acquire').mockImplementation((r: SubRequest) => {
    const k = `${r.exchange}:${r.symbol}`
    // the tiles' quotes and the panel's depth are counted apart
    const holds = r.mode === 3 ? depthHeld : held
    if (r.mode === 2) acquired.push(k)
    if (r.mode === 3) depthAcquired.push(r)
    holds.set(k, (holds.get(k) ?? 0) + 1)
    mostHeld = Math.max(mostHeld, held.size)
    const release = acquire(r)
    let done = false
    return () => {
      if (done) return
      done = true
      const n = (holds.get(k) ?? 1) - 1
      if (n === 0) holds.delete(k)
      else holds.set(k, n)
      release()
    }
  })
  const register = svc.polling.register
  jest
    .spyOn(svc.polling, 'register')
    .mockImplementation((c: PollConsumer, active: boolean | (() => boolean)) => {
      const off = register(c, active)
      if (c.kind !== 'depth') return off
      const k = c.key()
      depthPolls.push(k)
      let done = false
      return () => {
        if (done) return
        done = true
        const i = depthPolls.indexOf(k)
        if (i !== -1) depthPolls.splice(i, 1)
        off()
      }
    })
  fake = fakeWatchlists(o.view ?? web([NIFTY50]), o.shown ?? null)
  if (o.theme) usePrefs.setState({ theme: o.theme })
  const themed = (n: ReactElement) => (o.theme ? <ThemeProvider>{n}</ThemeProvider> : n)
  const strict = (n: ReactElement) => (o.strict ? <StrictMode>{n}</StrictMode> : n)
  await render(
    strict(
      <ServicesProvider value={svc}>
        <WatchlistsContext.Provider value={fake}>
          {themed(<WatchlistRoute />)}
        </WatchlistsContext.Provider>
      </ServicesProvider>,
    ),
  )
  await pass(10)
  return s
}

const textOf = (n: unknown): string =>
  typeof n === 'string' ? n : ((n as { children?: unknown[] }).children ?? []).map(textOf).join('')
const text = (id: string) => textOf(screen.getByTestId(id))
const flat = (id: string) =>
  StyleSheet.flatten(screen.getByTestId(id).props.style) as Record<string, unknown>
/** The tiles mounted, by key, in the order drawn. */
const tiles = () =>
  screen.queryAllByTestId(/^wl-tile-/).map((n) =>
    String(n.props.testID)
      .replace(/^wl-tile-/, '')
      .replace('-', ':'),
  )
/** The tile rows mounted, by row index. */
const mountedRows = () =>
  screen
    .queryAllByTestId(/^wl-grid-row-\d+$/)
    .map((n) => Number(String(n.props.testID).replace('wl-grid-row-', '')))
    .sort((a, b) => a - b)
/** The rows inside the clip view: those the trader sees. */
const shownRows = () => {
  const clip = flat('wl-grid')
  return mountedRows().filter((r) => {
    const top = flat(`wl-grid-row-${r}`).top as number
    return top >= 0 && top < (clip.height as number)
  })
}
const preferred = (id: string) => screen.getByTestId(id).props.hasTVPreferredFocus === true
/**
 * Every tile and tab made with the TV's preferred focus. On the TV each such view asks for the
 * focus as it is made, so one made after its ask was spent pulls the focus off where the remote
 * left it.
 */
const preferredIds = () =>
  screen
    .queryAllByTestId(/^wl-(tile|tab)-/)
    .filter((n) => n.props.hasTVPreferredFocus === true)
    .map((n) => String(n.props.testID))
const focusOn = async (id: string) => {
  await fireEvent(screen.getByTestId(id), 'focus')
  await pass(20)
}
const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id))
  await pass(20)
}
const pressBack = () =>
  act(() => {
    for (const back of [...backs].reverse()) if (back()) break
  })
/** The symbols each `multiquotes` request asked for, as `EX:SYM`, request by request. */
const seeds = () =>
  calls
    .filter((c) => c.url.endsWith('/api/v1/multiquotes'))
    .map((c) => (c.body as { symbols: Sym[] }).symbols.map((s) => `${s.exchange}:${s.symbol}`))
const keysOfRows = (items: WatchItem[], from: number, to: number) =>
  items.slice(from * 3, to * 3).map(keyOf)
const tick = (i: WatchItem, data: Record<string, number>) =>
  act(() => {
    sock?.serverSend({ type: 'market_data', symbol: i.symbol, exchange: i.exchange, mode: 2, data })
  })
const hint = () => text('wl-hint')
const sorted = (a: string[]) => [...a].sort()
/** Each `/api/v1/depth` read the server got. */
const depthCalls = () => calls.filter((c) => c.url.endsWith('/api/v1/depth'))
/** A mode-3 tick: the quote with its book (S12's market_data, mode 3). */
const depthTick = (i: WatchItem, data: Record<string, unknown>) =>
  act(() => {
    sock?.serverSend({ type: 'market_data', symbol: i.symbol, exchange: i.exchange, mode: 3, data })
  })
/** HDFCBANK's full mode-3 tick: its snapshot's values, the day's totals and five levels a side. */
const HDFC_TICK = {
  ltp: 1742.1,
  open: 1751,
  high: 1755,
  low: 1740,
  close: 1750,
  volume: 2_345_678,
  average_price: 1745.35,
  total_buy_quantity: 120_000,
  total_sell_quantity: 90_000,
  depth: bookAbout(1742.1),
}
const has = (id: string) => screen.queryByTestId(id) !== null
/** The WCAG contrast of two #rrggbb colours. */
const contrast = (a: string, b: string) => {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (bl ?? 0)
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05)
}

/**
 * The lines every case makes: each request's and the feed's, and the chart's calendar read that a
 * case's end cuts short (the services are disposed while it waits for the read bucket).
 */
const HARNESS_LOGS = {
  info: / INFO \[(http\] [\w/]+ (\d{3}|failed|timeout) \d+ms|ws\] (state \w+|closed \d+)|chart\] calendar read failed: defaults \{"name":"Error","message":"These services were disposed"\})$/,
  debug: / DEBUG \[ws\] /,
}

/** jest's React Native preset never says the app is active: the test does, as the TV would. */
const realCurrentState = Object.getOwnPropertyDescriptor(AppState, 'currentState')

beforeEach(() => {
  jest.useFakeTimers({ now: NOW })
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true })
  keepExpectedLogs(HARNESS_LOGS)
  useConnection.getState().reset()
  mockRouter.back.mockClear()
  mockRouter.push.mockClear()
  mockRouter.replace.mockClear()
  mockRouter.canGoBack.mockClear()
  mockRouter.canGoBack.mockImplementation(() => true)
  ;(pickForChart as jest.Mock).mockClear()
  mockFocus.on = true
  mockAwake.on.clear()
  acquired = []
  held = new Map()
  mostHeld = 0
  depthAcquired = []
  depthHeld = new Map()
  depthPolls = []
  usePrefs.setState(PREFS_DEFAULTS)
  sock = null
  wsOpen = null
  backs = []
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_e, h) => {
    const back = h as () => boolean
    backs.push(back)
    return {
      remove: () => {
        const i = backs.indexOf(back)
        if (i !== -1) backs.splice(i, 1)
      },
    }
  })
})
afterEach(async () => {
  // Device sign-in (design 9): every request the server got carried the device token, never a key.
  for (const c of calls) {
    expect(c.url).not.toMatch(/api_?key/i)
    expect(JSON.stringify(c.body ?? null)).not.toMatch(/api_?key/i)
    if (c.url.includes('/api/v1/')) expect(c.headers.authorization).toMatch(/^Bearer /)
  }
  calls = []
  await cleanup()
  if (services) disposeServices(services)
  services = null
  jest.restoreAllMocks()
  jest.useRealTimers()
  if (realCurrentState) Object.defineProperty(AppState, 'currentState', realCurrentState)
})

describe('the lists', () => {
  test("the web lists in order as tabs; the shown list's tiles three to a row; the line reads 'from OpenAlgo web'", async () => {
    await open({ view: web([NIFTY50, BANKS, FNO]) })
    expect(screen.getByTestId('watchlist-screen')).toBeTruthy()
    const tabs = screen.queryAllByTestId(/^wl-tab-/).map((n) => String(n.props.testID))
    expect(tabs).toEqual(['wl-tab-n50', 'wl-tab-banks', 'wl-tab-fno'])
    expect(['n50', 'banks', 'fno'].map((id) => text(`wl-tab-${id}`))).toEqual([
      'Nifty 50',
      'Banks',
      'F&O',
    ])
    expect(text('wl-line')).toBe('from OpenAlgo web')
    // seven symbols: rows of three, three and one, in the list's order
    expect(tiles()).toEqual(NIFTY50.items.map(keyOf))
    expect(mountedRows()).toEqual([0, 1, 2])
    const inRow = (r: number) =>
      screen
        .getByTestId(`wl-grid-row-${r}`)
        .queryAll((n) => typeof n.props.testID === 'string' && /^wl-tile-/.test(n.props.testID))
        .map((n) => String(n.props.testID))
    expect(inRow(0)).toEqual([RELIANCE, HDFCBANK, INFY].map(tileId))
    expect(inRow(2)).toEqual([tileId(ITC)])
    // no Try again for a fresh read
    expect(screen.queryByTestId('wl-retry')).toBeNull()
    // the first tile has the first focus
    expect(preferred(tileId(RELIANCE))).toBe(true)
  })

  test('on 2.0.3.8: one tab "Default list", the update line, no Try again, and NSE_INDEX:NIFTY first', async () => {
    await open({
      view: { kind: 'lists', source: 'default', lists: [DEFAULT_LIST], note: 'old_server' },
    })
    expect(screen.queryAllByTestId(/^wl-tab-/).map((n) => String(n.props.testID))).toEqual([
      'wl-tab-default',
    ])
    expect(text('wl-tab-default')).toBe('Default list')
    expect(text('wl-line')).toBe('Update OpenAlgo to 2.0.3.9 to see your web watchlists')
    expect(screen.queryByTestId('wl-retry')).toBeNull()
    expect(tiles()[0]).toBe('NSE_INDEX:NIFTY')
    expect(tiles()).toEqual(DEFAULT_LIST.items.map(keyOf))
  })

  test("each note's sentence shows in wl-line: no_scope, unreachable and stale; Try again shows for unreachable and stale only, and OK on it calls retry() once", async () => {
    const cases: [WatchlistsNote, 'web' | 'default', string, boolean][] = [
      [
        'no_scope',
        'default',
        'Sign this TV in again with Charts ticked to see your web watchlists',
        false,
      ],
      [
        'unreachable',
        'default',
        'Could not fetch your web watchlists: showing the default list',
        true,
      ],
      [
        'stale',
        'web',
        'Could not refresh your web watchlists: showing the last ones fetched',
        true,
      ],
    ]
    for (const [note, source, line, retry] of cases) {
      const lists = source === 'web' ? [NIFTY50] : [DEFAULT_LIST]
      await open({ view: { kind: 'lists', source, lists, note } })
      expect({ note, line: text('wl-line') }).toEqual({ note, line })
      expect({ note, retry: screen.queryByTestId('wl-retry') !== null }).toEqual({ note, retry })
      if (retry) {
        expect(text('wl-retry')).toBe('Try again')
        await press('wl-retry')
        expect(fake.retries).toBe(1)
      }
      await cleanup()
      if (services) disposeServices(services)
      services = null
    }
  })

  test('the default list with no note (no platform to read the lists on) has no line', async () => {
    await open({ view: { kind: 'lists', source: 'default', lists: [DEFAULT_LIST], note: null } })
    expect(text('wl-line')).toBe('')
    expect(screen.queryByTestId('wl-retry')).toBeNull()
  })
})

describe('a row at a time (Review Focus 3)', () => {
  test('a 250-symbol list: rows 0 to 3 mounted at first (12 mode-2 acquires). Focus on row 3: rows 1 to 3 shown and row 4 mounted. Focus on row 83: only rows 80 to 83 hold quotes. Never more than 15 held, and the released ones are exactly those unmounted', async () => {
    await open({ view: web([BIG]) })
    expect(mountedRows()).toEqual([0, 1, 2, 3])
    expect(shownRows()).toEqual([0, 1, 2])
    expect(acquired).toHaveLength(12)
    expect(sorted(acquired)).toEqual(sorted(keysOfRows(BIG.items, 0, 4)))
    // the held quotes are always exactly the mounted tiles'
    const check = () => {
      expect(sorted([...held.keys()])).toEqual(sorted(tiles()))
      expect(held.size).toBeLessThanOrEqual(15)
    }
    check()
    const first = (row: number) => tileId(BIG.items[row * 3] as WatchItem)
    for (const row of [1, 2, 3]) await focusOn(first(row))
    expect(shownRows()).toEqual([1, 2, 3])
    expect(mountedRows()).toEqual([0, 1, 2, 3, 4])
    check()
    for (let row = 4; row <= 83; row++) {
      await focusOn(first(row))
      check()
    }
    expect(shownRows()).toEqual([81, 82, 83])
    expect(mountedRows()).toEqual([80, 81, 82, 83])
    expect(sorted([...held.keys()])).toEqual(sorted(keysOfRows(BIG.items, 80, 84)))
    expect(held.size).toBe(10)
    expect(mostHeld).toBeLessThanOrEqual(15)
  })

  test('scrolling seeds only the newly mounted rows', async () => {
    await open({ view: web([BIG]) })
    await answered()
    // the first multiquotes body holds rows 0 to 3
    expect(seeds()).toHaveLength(1)
    expect(sorted(seeds()[0] as string[])).toEqual(sorted(keysOfRows(BIG.items, 0, 4)))
    const first = (row: number) => tileId(BIG.items[row * 3] as WatchItem)
    // rows 1 and 2 are shown already: nothing moves, nothing is read
    await focusOn(first(1))
    await focusOn(first(2))
    await answered()
    expect(seeds()).toHaveLength(1)
    // focus on row 3: one more read, holding only row 4's three symbols
    await focusOn(first(3))
    await answered()
    expect(seeds()).toHaveLength(2)
    expect(seeds()[1]).toEqual(keysOfRows(BIG.items, 4, 5))
    // back to row 0: every mounted row was seeded since the screen came to the front
    for (const row of [2, 1, 0]) await focusOn(first(row))
    await answered()
    expect(seeds()).toHaveLength(2)
  })

  test('a failed seed leaves its rows unseeded, so their next mount reads again; coming to the front again seeds again', async () => {
    let fail = true
    const warned = expectLog('warn', /\[watchlist\] could not seed quotes/)
    await open({
      view: web([BIG]),
      routes: {
        'POST /api/v1/multiquotes': (req) =>
          fail ? { status: 500, body: { status: 'error', message: 'down' } } : multiquotes(req),
      },
    })
    await answered()
    const failed = seeds().length
    expect(failed).toBeGreaterThanOrEqual(1)
    expect(warned.length).toBeGreaterThanOrEqual(1)
    fail = false
    const first = (row: number) => tileId(BIG.items[row * 3] as WatchItem)
    // row 4 mounts: the read holds it, and the rows the failed read left unseeded
    await focusOn(first(3))
    await answered()
    expect(sorted(seeds().at(-1) as string[])).toEqual(sorted(keysOfRows(BIG.items, 0, 5)))
    const n = seeds().length
    // the screen leaves the front and comes back: its mounted rows are read once more
    await act(() => {
      mockFocus.on = false
      for (const fn of mockFocus.subs) fn()
    })
    await pass(20)
    await act(() => {
      mockFocus.on = true
      for (const fn of mockFocus.subs) fn()
    })
    await answered()
    expect(seeds()).toHaveLength(n + 1)
    expect(sorted(seeds().at(-1) as string[])).toEqual(sorted(keysOfRows(BIG.items, 0, 5)))
  })

  test('holding Down over 80 rows reads a few times, not once a row: nothing is left queued at the rest, the last read holds the rows it rests on, and the chart history read after OK goes out at once', async () => {
    let historyAt: number | null = null
    await open({
      view: web([BIG]),
      routes: {
        'POST /api/v1/history': () => {
          historyAt = Date.now()
          return { status: 200, body: { status: 'success', data: [] } }
        },
      },
    })
    await answered()
    expect(seeds()).toHaveLength(1)
    const first = (row: number) => tileId(BIG.items[row * 3] as WatchItem)
    // the remote's key repeat: a row every 60 ms
    for (let row = 1; row <= 80; row++) {
      await focusOn(first(row))
      await pass(40)
    }
    await pass(300)
    // every multiquotes read while Down was held: at most two seeds (the first new row at once,
    // then the rows it rests on) and the feed's own poll, every 2 s, of the symbols its socket
    // does not carry yet (Milestone 2); on a row a time it was one read a row, 29 sent and the
    // rest still queued
    const sent = seeds().slice(1)
    const queued = (services as Services).scheduler.stats().queued
    // OK opens the chart: its history read shares the read bucket, and no seed waits ahead of it
    const asked = Date.now()
    void (services as Services).api
      .call(
        'history',
        {
          symbol: 'S240',
          exchange: 'NSE',
          interval: '1m',
          start_date: '2026-12-01',
          end_date: '2026-12-01',
        },
        z.unknown(),
      )
      .catch(() => {})
    await pass(50)
    const waited = historyAt === null ? 'still queued after 50 ms' : historyAt - asked
    expect({ readsWhileHeld: sent.length, queuedAtRest: queued.read, history: waited }).toEqual({
      readsWhileHeld: sent.length >= 1 && sent.length <= 5 ? sent.length : 'one to five',
      queuedAtRest: 0,
      history: typeof waited === 'number' && waited <= 50 ? waited : 'sent within 50 ms',
    })
    // the last read holds the rows the focus rests on: every tile mounted now
    expect(sorted(sent.at(-1) as string[])).toEqual(sorted(tiles()))
  })

  test('Back while the rows still move: once the screen has gone, no seed goes out', async () => {
    await open({ view: web([BIG]) })
    await answered()
    const first = (row: number) => tileId(BIG.items[row * 3] as WatchItem)
    for (let row = 1; row <= 40; row++) {
      await focusOn(first(row))
      await pass(40)
    }
    await pressBack()
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
    const n = seeds().length
    // the router takes the screen away
    await screen.unmount()
    await pass(10_000)
    expect(seeds()).toHaveLength(n)
  })

  test('a seed whose rows all scrolled away while it was out is dropped, and those rows are read again when they mount again', async () => {
    const row4 = keysOfRows(BIG.items, 4, 5)
    let stall = true
    await open({
      view: web([BIG]),
      routes: {
        'POST /api/v1/multiquotes': (req) => {
          const asked = (req.body as { symbols: Sym[] }).symbols.map(
            (s) => `${s.exchange}:${s.symbol}`,
          )
          // the server never answers the first read of row 4
          if (stall && asked.includes(row4[0] as string)) {
            stall = false
            return new Promise<ScriptedReply>(() => {})
          }
          return multiquotes(req)
        },
      },
    })
    await answered()
    const first = (row: number) => tileId(BIG.items[row * 3] as WatchItem)
    for (const row of [1, 2, 3]) {
      await focusOn(first(row))
      await pass(300)
    }
    // row 4 mounted: its read is out, unanswered
    expect(seeds().at(-1)).toEqual(row4)
    // down a row at a time, resting on each: row 4 leaves the window
    for (const row of [4, 5, 6, 7, 8]) {
      await focusOn(first(row))
      await pass(300)
    }
    expect(mountedRows()).not.toContain(4)
    const n = seeds().length
    // and back up: row 4 is mounted again, and read again
    for (const row of [7, 6, 5]) {
      await focusOn(first(row))
      await pass(300)
    }
    expect(mountedRows()).toContain(4)
    expect(seeds().slice(n)).toContainEqual(row4)
  })

  test('20 RELIANCE ticks in 1,000 ms: tileModel for RELIANCE runs with no two calls closer than 250 ms, the last tick shows within 250 ms of it, and tileModel runs for no other tile', async () => {
    await open({ view: web([NIFTY50]) })
    await answered()
    await pass(1_000)
    const real = model.tileModel
    const seen: { at: number; key: string; ltp: number | undefined }[] = []
    jest.spyOn(model, 'tileModel').mockImplementation((item, q, now) => {
      seen.push({ at: Date.now(), key: keyOf(item), ltp: q?.ltp })
      return real(item, q, now)
    })
    const start = Date.now()
    for (let i = 0; i < 20; i++) {
      await tick(RELIANCE, { ltp: 1300 + i })
      await pass(50)
    }
    await pass(300)
    expect(seen.filter((c) => c.key !== 'NSE:RELIANCE')).toEqual([])
    const mine = seen.filter((c) => c.key === 'NSE:RELIANCE')
    expect(mine.length).toBeGreaterThan(1)
    for (let i = 1; i < mine.length; i++) {
      expect((mine[i]?.at ?? 0) - (mine[i - 1]?.at ?? 0)).toBeGreaterThanOrEqual(250)
    }
    const last = mine.at(-1)
    expect(last?.ltp).toBe(1319)
    expect((last?.at ?? 0) - (start + 950)).toBeLessThanOrEqual(250)
    expect(text(`wl-price-NSE-RELIANCE`)).toBe('1,319.00')
  })

  test('every mounted tile ticking for a second commits the tiles at most once per 250 ms window (one shared ticker for the screen)', async () => {
    await open({ view: web([BIG]) })
    await answered()
    await pass(1_000)
    const commits: number[] = []
    // the same screen under a profiler: each commit of anything inside it is one call
    await cleanup()
    await render(
      <ServicesProvider value={services as Services}>
        <WatchlistsContext.Provider value={fake}>
          <Profiler id="wl" onRender={() => commits.push(Date.now())}>
            <WatchlistRoute />
          </Profiler>
        </WatchlistsContext.Provider>
      </ServicesProvider>,
    )
    await answered()
    await pass(1_000)
    commits.length = 0
    const mounted = BIG.items.slice(0, 12)
    for (let step = 0; step < 20; step++) {
      // each tile ticks at its own moment within each 50 ms
      for (const [i, item] of mounted.entries()) {
        await tick(item, { ltp: 200 + step + i / 100 })
        await pass(4)
      }
      await pass(2)
    }
    await pass(300)
    expect(commits.length).toBeGreaterThan(1)
    for (let i = 1; i < commits.length; i++) {
      expect((commits[i] ?? 0) - (commits[i - 1] ?? 0)).toBeGreaterThanOrEqual(250)
    }
    // and every tile shows its last tick
    for (const [i, item] of mounted.entries()) {
      expect(text(`wl-price-${item.exchange}-${item.symbol}`)).toBe(
        (219 + i / 100).toLocaleString('en-IN', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }),
      )
    }
  })

  test('moving the focus across 6 tiles calls tileModel for none of them', async () => {
    await open({ view: web([NIFTY50]) })
    await answered()
    await pass(500)
    const spy = jest.spyOn(model, 'tileModel')
    for (const i of [RELIANCE, HDFCBANK, INFY, TCS, ICICIBANK, SBIN]) await focusOn(tileId(i))
    expect(spy).not.toHaveBeenCalled()
    // and the hint followed the focus
    expect(hint()).toBe('OK: open chart · Arrows: move · Back: return to chart')
  })

  test('after a socket reconnect the mounted tiles are re-subscribed once and no unmounted tile is', async () => {
    const s = await open({ view: web([BIG]) })
    await answered()
    const first = (row: number) => tileId(BIG.items[row * 3] as WatchItem)
    for (const row of [1, 2, 3, 4]) await focusOn(first(row))
    await pass(500)
    // shown rows 2 to 4; rows 1 to 5 mounted
    expect(mountedRows()).toEqual([1, 2, 3, 4, 5])
    const before = s.ws.sockets.length
    await act(() => sock?.serverClose(1006))
    await pass(2_000)
    expect(s.ws.sockets.length).toBe(before + 1)
    wsOpen?.('')
    await act(() => {
      sock?.serverOpen()
      sock?.serverSend(AUTH_OK)
    })
    await pass(500)
    const subscribed = (sock as FakeSocket)
      .frames()
      .filter((f) => f.action === 'subscribe')
      .flatMap((f) => (f.symbols as Sym[]).map((x) => `${x.exchange}:${x.symbol}`))
    expect(sorted(subscribed)).toEqual(sorted(keysOfRows(BIG.items, 1, 6)))
  })
})

describe('the snapshot and the ticks (Review Focus 4)', () => {
  test("at 18:00 IST, feed live, no tick: every mounted tile shows the snapshot's price, change and range", async () => {
    jest.setSystemTime(EVENING)
    await open({ view: web([NIFTY50]) })
    await answered()
    await pass(500)
    expect(text('wl-price-NSE-RELIANCE')).toBe('1,285.60')
    expect(text('wl-change-NSE-RELIANCE')).toBe('+14.10 (+1.11%)')
    expect(text('wl-price-NSE-HDFCBANK')).toBe('1,742.10')
    expect(text('wl-change-NSE-HDFCBANK')).toBe('-7.90 (-0.45%)')
    for (const item of NIFTY50.items) {
      const k = `${item.exchange}-${item.symbol}`
      expect({ k, price: text(`wl-price-${k}`) }).not.toEqual({ k, price: '--' })
      // the range bar's mark sits on the day's range
      const mark = flat(`wl-mark-${k}`)
      expect(typeof mark.left).toBe('string')
    }
    // RELIANCE at 1,285.60 between 1,270 and 1,290: 78% along
    expect(flat('wl-mark-NSE-RELIANCE').left).toBe('78%')
  })

  test("a tick after the seed wins: a tick with an older seed in the store shows the tick's ltp", async () => {
    await open({ view: web([NIFTY50]) })
    await answered()
    expect(text('wl-price-NSE-RELIANCE')).toBe('1,285.60')
    await tick(RELIANCE, { ltp: 1291.4 })
    await pass(300)
    expect(text('wl-price-NSE-RELIANCE')).toBe('1,291.40')
  })

  test('a seed reply that lands after a tick taken later than its `at` changes nothing', async () => {
    let release: () => void = () => {}
    const held = new Promise<void>((r) => {
      release = r
    })
    await open({
      view: web([NIFTY50]),
      routes: {
        'POST /api/v1/multiquotes': async (req) => {
          await held
          return multiquotes(req)
        },
      },
    })
    await pass(200)
    expect(seeds()).toHaveLength(1)
    // the tick comes while the seed is out: it is newer than the seed's time
    await tick(RELIANCE, { ltp: 1299.9 })
    await pass(300)
    expect(text('wl-price-NSE-RELIANCE')).toBe('1,299.90')
    release()
    await answered()
    expect(text('wl-price-NSE-RELIANCE')).toBe('1,299.90')
    // the others take the snapshot
    expect(text('wl-price-NSE-INFY')).toBe('1,563.25')
  })

  test("a rising tile's edge and change are tokens.trade.dark.profit; a falling one's loss", async () => {
    await open({ view: web([NIFTY50]) })
    await answered()
    await pass(300)
    const { profit, loss } = tokens.trade.dark
    expect(flat('wl-edge-NSE-RELIANCE').borderColor).toBe(profit)
    expect(flat('wl-change-NSE-RELIANCE').color).toBe(profit)
    expect(flat('wl-edge-NSE-HDFCBANK').borderColor).toBe(loss)
    expect(flat('wl-change-NSE-HDFCBANK').color).toBe(loss)
  })

  // 16 sp change text needs 4.5:1: light's trade green is 3.2:1 on white, so the change is the
  // day text colour the depth panel uses (one green for one rise); the edge, a mark, keeps trade.*
  // (final review (d)).
  test("light: a rising tile's change is dayText's profit, its edge trade's", async () => {
    await open({ view: web([NIFTY50]), theme: 'light' })
    await answered()
    await pass(300)
    expect(flat('wl-change-NSE-RELIANCE').color).toBe(dayText.light.profit)
    expect(flat('wl-edge-NSE-RELIANCE').borderColor).toBe(tokens.trade.light.profit)
    expect(flat('wl-change-NSE-HDFCBANK').color).toBe(dayText.light.loss)
  })

  test("a tile's resting edge is thin (design 5.2), so the focused tile's 3 dp ring stands out (5.0.3): the ring's place is clear at rest", async () => {
    await open({ view: web([NIFTY50]) })
    await answered()
    await pass(300)
    const { profit } = tokens.trade.dark
    // at rest the 3 dp ring's place is clear on every tile
    for (const item of NIFTY50.items) {
      const tile = flat(tileId(item))
      expect({ id: tileId(item), ring: tile.borderColor, width: tile.borderWidth }).toEqual({
        id: tileId(item),
        ring: 'transparent',
        width: focus.ringWidth,
      })
    }
    // the day's colour is a thin edge inside the ring's place, taking no room from the four lines
    const edge = flat('wl-edge-NSE-RELIANCE')
    expect(edge.borderColor).toBe(profit)
    expect(edge.borderWidth).toBe(1)
    expect(edge.borderWidth as number).toBeLessThan(focus.ringWidth)
    expect(edge.position).toBe('absolute')
    // focused: the focus colour fills the 3 dp ring around the thin edge
    await focusOn(tileId(RELIANCE))
    expect(flat(tileId(RELIANCE)).borderColor).toBe(tokens.dark.primary)
    expect(flat(tileId(RELIANCE)).borderWidth).toBe(focus.ringWidth)
    expect(flat('wl-edge-NSE-RELIANCE').borderColor).toBe(profit)
    expect(flat(tileId(HDFCBANK)).borderColor).toBe('transparent')
  })
})

describe('the tabs', () => {
  test('passing three tabs 100 ms apart acquires quotes for none of their tiles; resting 300 ms on the third shows its list', async () => {
    const D = list('d', 'Metals', [at('NSE', 'TATASTEEL'), at('NSE', 'HINDALCO')])
    await open({ view: web([NIFTY50, BANKS, FNO, D]) })
    await answered()
    const base = acquired.length
    await focusOn('wl-tab-banks')
    await pass(80)
    await focusOn('wl-tab-fno')
    await pass(80)
    await focusOn('wl-tab-d')
    // none of the passed tabs' tiles is mounted or holds a quote
    expect(acquired.slice(base)).toEqual([])
    expect(tiles()).toEqual(NIFTY50.items.map(keyOf))
    await pass(279)
    expect(tiles()).toEqual(NIFTY50.items.map(keyOf))
    await pass(1)
    expect(tiles()).toEqual(D.items.map(keyOf))
    expect(sorted(acquired.slice(base))).toEqual(sorted(D.items.map(keyOf)))
    expect(fake.getState().shown).toBe('d')
  })

  test("Left and Right on the tabs show each list after the rest; an empty list says 'This list is empty on OpenAlgo web' and its tab has the focus", async () => {
    await open({ view: web([NIFTY50, BANKS, EMPTY]) })
    await answered()
    await focusOn('wl-tab-n50')
    await focusOn('wl-tab-banks')
    await pass(300)
    expect(tiles()).toEqual(BANKS.items.map(keyOf))
    const tab = screen.getByTestId('wl-tab-empty')
    await focusOn('wl-tab-empty')
    await pass(300)
    expect(tiles()).toEqual([])
    expect(text('wl-empty')).toBe('This list is empty on OpenAlgo web')
    // the tab keeps the focus: it is the same element, and nothing else asked for the focus
    expect(screen.getByTestId('wl-tab-empty')).toBe(tab)
    expect(screen.queryAllByTestId(/^wl-tile-/)).toEqual([])
    expect(hint()).toBe('Left/Right: lists · Back: return to chart')
    // Left: back to Banks after the rest
    await focusOn('wl-tab-banks')
    await pass(300)
    expect(tiles()).toEqual(BANKS.items.map(keyOf))
  })

  test('OK on a tab shows its list at once and focuses its first tile', async () => {
    await open({ view: web([NIFTY50, BANKS]) })
    await answered()
    await fireEvent(screen.getByTestId('wl-tab-banks'), 'focus')
    await fireEvent.press(screen.getByTestId('wl-tab-banks'))
    await pass(0)
    expect(fake.getState().shown).toBe('banks')
    expect(tiles()).toEqual(BANKS.items.map(keyOf))
    expect(preferred(tileId(HDFCBANK))).toBe(true)
    // the rest that follows changes nothing
    await pass(300)
    expect(tiles()).toEqual(BANKS.items.map(keyOf))
  })

  // Ruling M3-R3 (Claude's, task 9b, from the owner's TV): the Menu key reaches the screen's header,
  // as it reaches the top bar on the chart: here, the shown list's tab, from any row of tiles.
  test("Menu gives the shown list's tab the focus from any tile, and changes nothing else (ruling M3-R3)", async () => {
    const keys: Array<(e: { eventType: string; eventKeyAction?: number }) => void> = []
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
    const menu = () =>
      act(() => {
        for (const action of [0, 1])
          for (const k of [...keys]) k({ eventType: 'menu', eventKeyAction: action })
      })
    await open({ view: web([NIFTY50, BANKS, FNO]), shown: 'banks' })
    await focusOn(tileId(SBIN))
    await focusOn(tileId(KOTAKBANK))
    const before = new Set(preferredIds())
    await menu()
    await pass(20)
    expect(preferredIds().filter((id) => !before.has(id))).toEqual(['wl-tab-banks'])
    await focusOn('wl-tab-banks')
    expect(hint()).toBe(tabsHint({ lists: 3, empty: false, retry: false }))
    // the list shown stays; no pick, no leave
    expect(tiles()).toEqual(BANKS.items.map(keyOf))
    expect(mockRouter.back).not.toHaveBeenCalled()
    // Menu's key up alone asks for nothing
    const again = new Set(preferredIds())
    await act(() => {
      for (const k of [...keys]) k({ eventType: 'menu', eventKeyAction: 1 })
    })
    await pass(20)
    expect(preferredIds().filter((id) => !again.has(id))).toEqual([])
  })

  test("Up from the top row reaches the shown list's tab: the tabs row is a focus guide whose one destination is that tab", async () => {
    // the module the screen reads it from (an import's namespace is a copy of its getters)
    const rn = require('react-native') as typeof import('react-native')
    const Guide = rn.TVFocusGuideView
    const seen: unknown[][] = []
    const spy = (p: ComponentProps<typeof Guide>) => {
      if (p.testID === 'wl-tabs') seen.push([...(p.destinations ?? [])])
      return <Guide {...p} />
    }
    // react-native exports it through a getter; typed here as a plain value so the getter can be spied
    type Getter = { TVFocusGuideView: { component: typeof spy } }
    jest
      .spyOn(rn as unknown as Getter, 'TVFocusGuideView', 'get')
      .mockReturnValue(spy as unknown as Getter['TVFocusGuideView'])
    await open({ view: web([NIFTY50, BANKS, FNO]), shown: 'banks' })
    /** The destinations by testID (each is the view a tab's ref holds; the views are too big to print). */
    const named = () =>
      (seen.at(-1) ?? []).map((d) => String((d as { props?: { testID?: unknown } }).props?.testID))
    expect(named()).toEqual(['wl-tab-banks'])
    // OK on another tab: the guide's destination follows the list shown
    await press('wl-tab-fno')
    expect(named()).toEqual(['wl-tab-fno'])
  })

  // Android's focus search leaves a guide by the whole screen unless a trap keeps it in: Right on
  // the last tab found the row-0, column-1 tile (final review). Up and Down stay free: Down from a
  // tab reaches the tiles; Try again sits inside the guide, so Right still reaches it.
  test('Left and Right at the end of the tabs stay on the tabs row; Up and Down leave it', async () => {
    await open({ view: web([NIFTY50, BANKS]), shown: 'banks' })
    const tabs = screen.getByTestId('wl-tabs')
    // the props one by one: a destination is a view too big to print
    const { trapFocusLeft, trapFocusRight, trapFocusUp, trapFocusDown } = tabs.props
    expect([trapFocusLeft, trapFocusRight]).toEqual([true, true])
    expect([trapFocusUp, trapFocusDown]).toEqual([undefined, undefined])
  })

  test('the screen opens on the shown list, else the first', async () => {
    await open({ view: web([NIFTY50, BANKS]), shown: 'banks' })
    expect(tiles()).toEqual(BANKS.items.map(keyOf))
    expect(preferred(tileId(HDFCBANK))).toBe(true)
    await cleanup()
    if (services) disposeServices(services)
    await open({ view: web([NIFTY50, BANKS]), shown: 'gone' })
    expect(tiles()).toEqual(NIFTY50.items.map(keyOf))
  })
})

describe('focus is never lost when things change under it (Review Focus 5)', () => {
  test("loading: the focused 'Fetching your web watchlists…' tab and 9 empty tile frames (wl-frame-0 to 8); the lists arriving give the first tile the focus", async () => {
    await open({ view: { kind: 'loading' } })
    expect(text('wl-tab-loading')).toBe('Fetching your web watchlists…')
    expect(preferred('wl-tab-loading')).toBe(true)
    expect(text('wl-line')).toBe('Fetching your web watchlists…')
    const frames = screen.queryAllByTestId(/^wl-frame-\d$/).map((n) => String(n.props.testID))
    expect(frames).toEqual(Array.from({ length: 9 }, (_, i) => `wl-frame-${i}`))
    expect(tiles()).toEqual([])
    expect(acquired).toEqual([])
    // the panel's place is its empty frame (Milestone 3, task 6)
    expect(screen.getByTestId('wl-depth-frame')).toBeTruthy()
    // while loading only Back does anything
    expect(hint()).toBe('Back: return to chart')
    await act(() => fake.set(web([NIFTY50, BANKS])))
    await pass(20)
    expect(screen.queryByTestId('wl-tab-loading')).toBeNull()
    expect(screen.queryAllByTestId(/^wl-frame-/)).toEqual([])
    expect(tiles()).toEqual(NIFTY50.items.map(keyOf))
    expect(preferred(tileId(RELIANCE))).toBe(true)
    expect(hint()).toBe('OK: open chart · Up: lists · Back: return to chart')
  })

  test('a refresh without the focused symbol gives the focus to the first tile', async () => {
    await open({ view: web([NIFTY50]) })
    await answered()
    await focusOn(tileId(TCS))
    // the first tile as it was made; to take the focus it must be made again, preferred
    const before = screen.getByTestId(tileId(RELIANCE))
    await act(() =>
      fake.set(
        web([
          list(
            'n50',
            'Nifty 50',
            NIFTY50.items.filter((i) => i !== TCS),
          ),
        ]),
      ),
    )
    await pass(20)
    expect(tiles()).not.toContain('NSE:TCS')
    expect(screen.getByTestId(tileId(RELIANCE))).not.toBe(before)
    expect(preferred(tileId(RELIANCE))).toBe(true)
    expect(shownRows()).toEqual([0, 1])
  })

  test('a refresh that shrinks the list under a deep focus mounts its first rows, and the first tile takes the focus', async () => {
    await open({ view: web([BIG]) })
    await answered()
    const first = (row: number) => tileId(BIG.items[row * 3] as WatchItem)
    for (let row = 1; row <= 40; row++) await focusOn(first(row))
    expect(shownRows()).toEqual([38, 39, 40])
    await act(() => fake.set(web([list('big', 'All', many(5, 500))])))
    await pass(20)
    // never nothing: the two rows there are, and the first tile has the focus
    expect(mountedRows()).toEqual([0, 1])
    expect(shownRows()).toEqual([0, 1])
    expect(preferred('wl-tile-NSE-S500')).toBe(true)
    expect(sorted([...held.keys()])).toEqual(sorted(many(5, 500).map(keyOf)))
  })

  test('a refresh without the shown list shows the first list, and its tab has the focus', async () => {
    await open({ view: web([NIFTY50, BANKS]), shown: 'banks' })
    await answered()
    expect(tiles()).toEqual(BANKS.items.map(keyOf))
    await focusOn('wl-tab-banks')
    await act(() => fake.set(web([NIFTY50, FNO])))
    await pass(20)
    expect(tiles()).toEqual(NIFTY50.items.map(keyOf))
    expect(preferred('wl-tab-n50')).toBe(true)
    expect(fake.getState().shown).toBe('n50')
    expect(hint()).toBe('OK or Down: symbols · Left/Right: lists · Back: return to chart')
  })

  test('a refresh that inserts two rows above the focused tile keeps the focus on the same tile, shown', async () => {
    const thirty = list('big', 'All', many(30))
    await open({ view: web([thirty]) })
    await answered()
    const focused = thirty.items[12] as WatchItem
    for (const row of [1, 2, 3, 4]) await focusOn(tileId(thirty.items[row * 3] as WatchItem))
    expect(shownRows()).toEqual([2, 3, 4])
    // six new symbols ahead of the rest: the focused tile is now on row 6
    await act(() => fake.set(web([list('big', 'All', [...many(6, 900), ...thirty.items])])))
    await pass(20)
    expect(preferred(tileId(focused))).toBe(true)
    expect(shownRows()).toEqual([4, 5, 6])
    const row6 = screen
      .getByTestId('wl-grid-row-6')
      .queryAll((n) => n.props.testID === tileId(focused))
    expect(row6).toHaveLength(1)
  })

  test('scrolling down until row 0 unmounts and back up to row 1 makes row 0 again with no tile preferred: an ask is spent once the focus has moved', async () => {
    const thirty = list('big', 'All', many(30))
    await open({ view: web([thirty]) })
    await answered()
    const first = (row: number) => tileId(thirty.items[row * 3] as WatchItem)
    // the first tile is asked for the focus, and takes it, as on the TV
    expect(preferredIds()).toEqual([first(0)])
    await focusOn(first(0))
    for (const row of [1, 2, 3, 4]) await focusOn(first(row))
    expect(mountedRows()).not.toContain(0)
    for (const row of [3, 2, 1]) await focusOn(first(row))
    expect(mountedRows()).toContain(0)
    expect(shownRows()).toEqual([1, 2, 3])
    // row 0 is made again: none of its tiles asks for the focus the remote left on row 1
    expect(preferredIds()).toEqual([])
    expect(hint()).toBe('OK: open chart · Arrows: move · Back: return to chart')
  })

  test('resting on a tab whose list holds the last asked symbol makes its tiles with none preferred, and the tab keeps the focus', async () => {
    const OTHER = list('other', 'Other', [AXISBANK, KOTAKBANK, ITC, RELIANCE])
    await open({ view: web([NIFTY50, BANKS, OTHER]) })
    await answered()
    expect(preferredIds()).toEqual([tileId(RELIANCE)])
    await focusOn(tileId(RELIANCE))
    // Up to the tabs, Right to Banks and rest: Banks shows
    await focusOn('wl-tab-n50')
    await focusOn('wl-tab-banks')
    await pass(300)
    expect(tiles()).toEqual(BANKS.items.map(keyOf))
    // Left to Nifty 50 and rest: its tiles are made again, RELIANCE first, none asking for the focus
    const tab = screen.getByTestId('wl-tab-n50')
    await focusOn('wl-tab-n50')
    await pass(300)
    expect(tiles()).toEqual(NIFTY50.items.map(keyOf))
    expect(preferredIds()).toEqual([])
    expect(screen.getByTestId('wl-tab-n50')).toBe(tab)
    expect(hint()).toBe('OK or Down: symbols · Left/Right: lists · Back: return to chart')
    // a list holding RELIANCE on another row: the same
    await focusOn('wl-tab-banks')
    await focusOn('wl-tab-other')
    await pass(300)
    expect(tiles()).toEqual(OTHER.items.map(keyOf))
    expect(preferredIds()).toEqual([])
    // OK on a tab still asks for its first tile
    await press('wl-tab-n50')
    expect(preferredIds()).toEqual([tileId(RELIANCE)])
  })

  test('a refresh that brings back a tab asked for earlier makes it with no preferred focus', async () => {
    await open({ view: web([NIFTY50, BANKS]), shown: 'banks' })
    await answered()
    await focusOn('wl-tab-banks')
    // the shown list goes: the first list shows, and its tab is asked for the focus and takes it
    await act(() => fake.set(web([NIFTY50, FNO])))
    await pass(20)
    expect(preferred('wl-tab-n50')).toBe(true)
    await focusOn('wl-tab-n50')
    // Right to F&O and rest: F&O shows
    await focusOn('wl-tab-fno')
    await pass(300)
    expect(fake.getState().shown).toBe('fno')
    // a refresh takes Nifty 50 away, and the next brings it back
    await act(() => fake.set(web([FNO])))
    await pass(20)
    expect(screen.queryByTestId('wl-tab-n50')).toBeNull()
    await act(() => fake.set(web([NIFTY50, FNO])))
    await pass(20)
    expect(screen.getByTestId('wl-tab-n50')).toBeTruthy()
    expect(preferredIds()).toEqual([])
  })

  test('Try again going away (a read that worked) gives the shown tab the focus', async () => {
    await open({ view: web([NIFTY50], 'stale') })
    await focusOn('wl-retry')
    expect(hint()).toBe('OK: try again · Back: return to chart')
    await act(() => fake.set(web([NIFTY50])))
    await pass(20)
    expect(screen.queryByTestId('wl-retry')).toBeNull()
    expect(preferred('wl-tab-n50')).toBe(true)
  })
})

describe('OK and Back', () => {
  test("OK on a tile: pickForChart({exchange: 'NSE', symbol: 'RELIANCE'}) and router.back() once, even on a double press; Back: router.back() and no pick", async () => {
    await open({ view: web([NIFTY50]) })
    await answered()
    await fireEvent.press(screen.getByTestId(tileId(RELIANCE)))
    await fireEvent.press(screen.getByTestId(tileId(RELIANCE)))
    await pass(20)
    expect(pickForChart).toHaveBeenCalledTimes(1)
    expect(pickForChart).toHaveBeenCalledWith({ exchange: 'NSE', symbol: 'RELIANCE' })
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
    // Back while it goes: nothing more (a second back would leave the app)
    await pressBack()
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
    await cleanup()
    if (services) disposeServices(services)

    await open({ view: web([NIFTY50]) })
    ;(pickForChart as jest.Mock).mockClear()
    mockRouter.back.mockClear()
    await pressBack()
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
    expect(pickForChart).not.toHaveBeenCalled()
    await pressBack()
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
  })

  test("Back is the watchlist's only while it is in front: with another screen over it, the watchlist hears no Back (Task 4 review, carried to Task 5)", async () => {
    await open({ view: web([NIFTY50]) })
    expect(backs).toHaveLength(1)
    await act(() => {
      mockFocus.on = false
      for (const fn of mockFocus.subs) fn()
    })
    await pass(10)
    // out of the front its listener is gone: Back is the screen's in front, never this one's
    expect(backs).toHaveLength(0)
    await pressBack()
    expect(mockRouter.back).not.toHaveBeenCalled()
    await act(() => {
      mockFocus.on = true
      for (const fn of mockFocus.subs) fn()
    })
    await pass(10)
    expect(backs).toHaveLength(1)
    await pressBack()
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
  })

  test('Back never latches: with nothing beneath (a cold start onto /watchlist through the app link), Back replaces the route with the chart, and OK on a tile picks and does the same', async () => {
    mockRouter.canGoBack.mockImplementation(() => false)
    await open({ view: web([NIFTY50]) })
    await pressBack()
    // never swallowed for good: the chart takes the screen's place
    expect(mockRouter.back).not.toHaveBeenCalled()
    expect(mockRouter.replace).toHaveBeenCalledTimes(1)
    expect(mockRouter.replace).toHaveBeenLastCalledWith('/')
    await cleanup()
    if (services) disposeServices(services)

    mockRouter.replace.mockClear()
    await open({ view: web([NIFTY50]) })
    await answered()
    await fireEvent.press(screen.getByTestId(tileId(RELIANCE)))
    await fireEvent.press(screen.getByTestId(tileId(RELIANCE)))
    await pass(20)
    expect(pickForChart).toHaveBeenCalledTimes(1)
    expect(pickForChart).toHaveBeenCalledWith({ exchange: 'NSE', symbol: 'RELIANCE' })
    expect(mockRouter.back).not.toHaveBeenCalled()
    expect(mockRouter.replace).toHaveBeenCalledTimes(1)
    expect(mockRouter.replace).toHaveBeenLastCalledWith('/')
  })

  test('a leave that did not take the screen away does not latch: back in front, Back and OK work again', async () => {
    await open({ view: web([NIFTY50]) })
    await answered()
    await pressBack()
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
    // the screen left the front and came back without going (the app sent to the background)
    await act(() => {
      mockFocus.on = false
      for (const fn of mockFocus.subs) fn()
    })
    await pass(10)
    await act(() => {
      mockFocus.on = true
      for (const fn of mockFocus.subs) fn()
    })
    await pass(10)
    await pressBack()
    expect(mockRouter.back).toHaveBeenCalledTimes(2)
    await act(() => {
      mockFocus.on = false
      for (const fn of mockFocus.subs) fn()
    })
    await pass(10)
    await act(() => {
      mockFocus.on = true
      for (const fn of mockFocus.subs) fn()
    })
    await pass(10)
    await press(tileId(HDFCBANK))
    expect(pickForChart).toHaveBeenCalledWith({ exchange: 'NSE', symbol: 'HDFCBANK' })
    expect(mockRouter.back).toHaveBeenCalledTimes(3)
  })

  test('hints: a top-row tile, a lower row, the tabs with one list and with three, and Try again, as Task 1 words them', async () => {
    await open({ view: web([NIFTY50]) })
    await focusOn(tileId(HDFCBANK))
    expect(hint()).toBe('OK: open chart · Up: lists · Back: return to chart')
    await focusOn(tileId(ICICIBANK))
    expect(hint()).toBe('OK: open chart · Arrows: move · Back: return to chart')
    await focusOn('wl-tab-n50')
    expect(hint()).toBe('OK or Down: symbols · Back: return to chart')
    await cleanup()
    if (services) disposeServices(services)

    await open({ view: web([NIFTY50, BANKS, FNO]) })
    await focusOn('wl-tab-banks')
    expect(hint()).toBe('OK or Down: symbols · Left/Right: lists · Back: return to chart')
    await cleanup()
    if (services) disposeServices(services)

    await open({ view: web([NIFTY50], 'stale') })
    await focusOn('wl-tab-n50')
    expect(hint()).toBe('OK or Down: symbols · Right: try again · Back: return to chart')
    await focusOn('wl-retry')
    expect(hint()).toBe(WATCHLIST_HINT.retry)
  })
})

describe('the screen', () => {
  test('the watchlist keep-awake tag is active while the screen is in front', async () => {
    await open({ view: web([NIFTY50]) })
    await pass(10)
    expect(mockAwake.on.has('openalgo-tv-watchlist')).toBe(true)
    await act(() => {
      mockFocus.on = false
      for (const fn of mockFocus.subs) fn()
    })
    await pass(10)
    expect(mockAwake.on.has('openalgo-tv-watchlist')).toBe(false)
    // out of the front, no tile holds a quote, and the panel no depth
    expect(held.size).toBe(0)
    expect(depthHeld.size).toBe(0)
    await act(() => {
      mockFocus.on = true
      for (const fn of mockFocus.subs) fn()
    })
    await pass(10)
    expect(mockAwake.on.has('openalgo-tv-watchlist')).toBe(true)
  })

  test("no focusable element names Buy, Sell or an order; the panel's Buy and Sell totals are text that cannot take the focus", async () => {
    await open({ view: web([list('d', 'Depth', [HDFCBANK, ...NIFTY50.items]), BANKS], 'stale') })
    await answered()
    await depthTick(HDFCBANK, HDFC_TICK)
    await pass(300)
    expect(text('wl-depth-buy')).toBe('Buy 1.2L')
    expect(text('wl-depth-sell')).toBe('Sell 90K')
    const focusable = screen.container.queryAll(
      (n) =>
        (typeof n.props.onFocus === 'function' || typeof n.props.onPress === 'function') &&
        n.props.focusable !== false,
    )
    expect(focusable.length).toBeGreaterThan(5)
    for (const n of focusable) {
      const words = textOf(n)
      expect({ words, order: /\b(buy|sell|order)/i.test(words) }).toEqual({ words, order: false })
    }
    // the panel holds nothing the remote can reach or press: its Buy and Sell are words
    const panel = screen.getByTestId('wl-depth')
    const reachable = panel.queryAll(
      (n) =>
        typeof n.props.onFocus === 'function' ||
        typeof n.props.onPress === 'function' ||
        n.props.focusable === true ||
        n.props.hasTVPreferredFocus === true,
    )
    expect(reachable).toEqual([])
    expect(panel.props.focusable).not.toBe(true)
    // every Buy or Sell on the screen is in the panel's totals
    const named = screen.container.queryAll(
      (n) =>
        typeof n.type === 'string' &&
        (n.props.children === DEPTH_COPY.buy || n.props.children === DEPTH_COPY.sell),
    )
    expect(named.length).toBe(2)
    for (const n of named) expect(panel.queryAll((x) => x === n)).toHaveLength(1)
  })
})

/** A list with HDFCBANK first, so it is the tile the focus starts on. */
const HDFC_FIRST = list('d', 'Depth', [HDFCBANK, RELIANCE, INFY, TCS, ICICIBANK, SBIN])
/** The bid or ask cells drawn, by index. */
const levelsDrawn = (side: 'bid' | 'ask') =>
  screen
    .queryAllByTestId(new RegExp(`^wl-depth-${side}-\\d$`))
    .map((n) => Number(String(n.props.testID).replace(`wl-depth-${side}-`, '')))
/** A level's quantity and price as drawn: `[qty, price]`. */
const level = (side: 'bid' | 'ask', i: number) => [
  text(`wl-depth-${side}-qty-${i}`),
  text(`wl-depth-${side}-price-${i}`),
]
/** The panel's values: open, high, low, prev close, volume and ATP, as drawn. */
const stats = () =>
  Object.fromEntries(
    ['open', 'high', 'low', 'close', 'volume', 'atp']
      .filter((k) => has(`wl-depth-${k}`))
      .map((k) => [k, text(`wl-depth-${k}`)]),
  )
const leaveFront = () =>
  act(() => {
    mockFocus.on = false
    for (const fn of mockFocus.subs) fn()
  })
const backToFront = () =>
  act(() => {
    mockFocus.on = true
    for (const fn of mockFocus.subs) fn()
  })
/**
 * Each render of the depth panel from now on, by its time (task 6b): the panel calls its data hook
 * once a render, so this counts the panel's renders, whatever made them.
 */
const panelRenders = () => {
  const real = depthHook.useDepthPanel
  const at: number[] = []
  jest.spyOn(depthHook, 'useDepthPanel').mockImplementation((item) => {
    at.push(Date.now())
    return real(item)
  })
  return at
}
/** No two of these times closer than 250 ms: at most four renders a second (design 5.2). */
const expectApart = (at: number[]) => {
  for (let i = 1; i < at.length; i++) {
    const gap = (at[i] ?? 0) - (at[i - 1] ?? 0)
    expect({ i, gap, apart: gap >= 250 }).toEqual({ i, gap, apart: true })
  }
}

describe('the depth panel follows the resting focus (Milestone 3, task 6; Review Focus 3)', () => {
  test('focus passing three tiles 100 ms apart acquires depth for none of them; resting 300 ms on HDFCBANK acquires {mode: 3, depth: 5} for it once, and moving on releases it', async () => {
    await open({ view: web([NIFTY50]) })
    await answered()
    // the first tile has the focus at open, and rested there
    expect(depthAcquired).toEqual([{ exchange: 'NSE', symbol: 'RELIANCE', mode: 3, depth: 5 }])
    depthAcquired = []
    for (const i of [INFY, TCS, ICICIBANK]) {
      await focusOn(tileId(i))
      await pass(80)
    }
    expect(depthAcquired).toEqual([])
    await focusOn(tileId(HDFCBANK))
    await pass(279)
    expect(depthAcquired).toEqual([])
    await pass(1)
    expect(depthAcquired).toEqual([{ exchange: 'NSE', symbol: 'HDFCBANK', mode: 3, depth: 5 }])
    // one symbol's depth at a time: RELIANCE's went when HDFCBANK's came
    expect([...depthHeld.keys()]).toEqual(['NSE:HDFCBANK'])
    // the socket carries HDFCBANK at mode 3 with five levels
    await pass(200)
    const deep = (sock as FakeSocket)
      .frames()
      .filter((f) => f.action === 'subscribe' && f.mode === 3)
      .at(-1)
    expect(deep).toEqual({ action: 'subscribe', symbols: [HDFCBANK], mode: 3, depth: 5 })
    // still resting there: no second acquire
    await pass(1_000)
    expect(depthAcquired).toHaveLength(1)
    // moving on releases it, once the focus rests on the next tile
    await focusOn(tileId(SBIN))
    await pass(300)
    expect(depthHeld.has('NSE:HDFCBANK')).toBe(false)
    expect([...depthHeld.keys()]).toEqual(['NSE:SBIN'])
  })

  test("the panel shows HDFCBANK's 5 bids and 5 asks, Buy and Sell totals with the ratio bar, O, H, L, Prev close, Volume, ATP and 'Updated 10:42:13'; the circuit row only when both limits are sent", async () => {
    await open({ view: web([HDFC_FIRST]) })
    await pass(300)
    await depthTick(HDFCBANK, HDFC_TICK)
    await pass(10)
    expect(text('wl-depth-header')).toBe('HDFCBANK NSE')
    expect(levelsDrawn('bid')).toEqual([0, 1, 2, 3, 4])
    expect(levelsDrawn('ask')).toEqual([0, 1, 2, 3, 4])
    expect(level('bid', 0)).toEqual(['100', '1,742.05'])
    expect(level('bid', 4)).toEqual(['500', '1,741.85'])
    expect(level('ask', 0)).toEqual(['400', '1,742.15'])
    expect(level('ask', 4)).toEqual(['80', '1,742.35'])
    // the owner's sketch (design 5.2): the price and change under the name, the 'Qty Bid | Ask Qty'
    // head over the levels, and 'Buy <total> [ratio bar] Sell <total>' under them (final review (a))
    const head = screen.getByTestId('wl-depth-head')
    expect(
      head.children.length > 0 &&
        ['qty-bid', 'bid', 'ask', 'qty-ask'].map((w) => text(`wl-depth-head-${w}`)),
    ).toEqual(['Qty', 'Bid', 'Ask', 'Qty'])
    // every panel view by testID, in the tree's order
    const order = screen.getAllByTestId(/^wl-depth-/).map((n) => String(n.props.testID))
    const at = (id: string) => order.indexOf(id)
    expect(at('wl-depth-header')).toBeLessThan(at('wl-depth-price'))
    expect(at('wl-depth-price')).toBeLessThan(at('wl-depth-head'))
    expect(at('wl-depth-head')).toBeLessThan(at('wl-depth-level-0'))
    expect(at('wl-depth-level-4')).toBeLessThan(at('wl-depth-totals'))
    // on the totals line: Buy and its total, the ratio bar, Sell and its total, in that order
    expect(at('wl-depth-totals')).toBeLessThan(at('wl-depth-buy'))
    expect(at('wl-depth-buy')).toBeLessThan(at('wl-depth-ratio'))
    expect(at('wl-depth-ratio')).toBeLessThan(at('wl-depth-sell'))
    expect(at('wl-depth-sell')).toBeLessThan(at('wl-depth-open'))
    // the bars: one scale for the panel, the largest level (500) full
    expect(flat('wl-depth-bidbar-4').width).toBe('100%')
    expect(flat('wl-depth-bidbar-0').width).toBe('20%')
    expect(flat('wl-depth-askbar-0').width).toBe('80%')
    expect(text('wl-depth-buy')).toBe('Buy 1.2L')
    expect(text('wl-depth-sell')).toBe('Sell 90K')
    // the ratio bar: buy's share of the two totals
    expect(screen.getByTestId('wl-depth-ratio')).toBeTruthy()
    expect(flat('wl-depth-ratio-buy').flexGrow).toBeCloseTo(120 / 210, 6)
    expect(flat('wl-depth-ratio-sell').flexGrow).toBeCloseTo(90 / 210, 6)
    expect(stats()).toEqual({
      open: '1,751.00',
      high: '1,755.00',
      low: '1,740.00',
      close: '1,750.00',
      volume: '23,45,678',
      atp: '1,745.35',
    })
    for (const label of ['Open', 'High', 'Low', 'Prev close', 'Volume', 'ATP']) {
      expect(screen.getByText(label)).toBeTruthy()
    }
    expect(text('wl-depth-updated')).toBe('Updated 10:42:13')
    // no sentence while the book is live and the market open
    expect(has('wl-depth-line')).toBe(false)
    // the circuit row: not for one limit
    expect(has('wl-depth-circuit')).toBe(false)
    await depthTick(HDFCBANK, { ...HDFC_TICK, upper_circuit: 1927 })
    await pass(300)
    expect(has('wl-depth-circuit')).toBe(false)
    await depthTick(HDFCBANK, { ...HDFC_TICK, upper_circuit: 1927, lower_circuit: 1577 })
    await pass(300)
    expect(text('wl-depth-circuit')).toBe('Circuit 1,577.00 to 1,927.00')
  })

  test("NSE_INDEX:NIFTY: no mode-3 acquire; 'Indices have no market depth' with open, high, low and close", async () => {
    await open({ view: web([list('i', 'Indices', [NIFTY, RELIANCE])]) })
    await answered()
    await pass(5_000)
    expect(depthAcquired).toEqual([])
    expect(depthCalls()).toEqual([])
    expect(depthPolls).toEqual([])
    expect(text('wl-depth-header')).toBe('NIFTY NSE_INDEX')
    expect(text('wl-depth-line')).toBe('Indices have no market depth')
    expect(DEPTH_COPY.index).toBe('Indices have no market depth')
    expect(stats()).toEqual({
      open: '24,050.00',
      high: '24,150.50',
      low: '24,001.25',
      close: '24,012.10',
    })
    // no book, no totals, no volume or average for an index
    expect(levelsDrawn('bid')).toEqual([])
    expect(has('wl-depth-buy')).toBe(false)
    expect(has('wl-depth-ratio')).toBe(false)
  })

  test('10 depth ticks in 1,000 ms: no two renders of the panel closer than 250 ms, and the last tick shows within 250 ms of it (task 6b: renders counted, not ladderRows calls)', async () => {
    await open({ view: web([HDFC_FIRST]) })
    await pass(300)
    await depthTick(HDFCBANK, HDFC_TICK)
    await pass(1_000)
    const renders = panelRenders()
    const start = Date.now()
    for (let i = 0; i < 10; i++) {
      await depthTick(HDFCBANK, { ...HDFC_TICK, depth: bookAbout(1742.1 + i) })
      await pass(100)
    }
    await pass(300)
    expect(renders.length).toBeGreaterThan(1)
    expectApart(renders)
    expect((renders.at(-1) ?? 0) - (start + 900)).toBeLessThanOrEqual(250)
    expect(level('bid', 0)).toEqual(['100', '1,751.05'])
  })

  test('10 price-only ticks in 1,000 ms: no two renders of the panel closer than 250 ms, and the last price shows within 250 ms of it (task 6b)', async () => {
    await open({ view: web([HDFC_FIRST]) })
    await pass(300)
    await depthTick(HDFCBANK, HDFC_TICK)
    await pass(1_000)
    const renders = panelRenders()
    const start = Date.now()
    for (let i = 0; i < 10; i++) {
      await tick(HDFCBANK, { ltp: 1742.1 + i })
      await pass(100)
    }
    await pass(300)
    expect(renders.length).toBeGreaterThan(1)
    expectApart(renders)
    expect((renders.at(-1) ?? 0) - (start + 900)).toBeLessThanOrEqual(250)
    expect(text('wl-depth-price')).toBe('1,751.10')
  })

  test('the feed flipping between live and polling 10 times in 1,000 ms: no two renders of the panel closer than 250 ms, and the depth consumer follows the last state (task 6b)', async () => {
    await open({ view: web([HDFC_FIRST]) })
    await pass(300)
    await depthTick(HDFCBANK, HDFC_TICK)
    await pass(1_000)
    const renders = panelRenders()
    for (let i = 0; i < 10; i++) {
      await act(() => useConnection.getState().set({ feed: i % 2 === 0 ? 'polling' : 'live' }))
      await pass(100)
    }
    await pass(300)
    expectApart(renders)
    // live again: no depth consumer, mode 3 held, the book shown
    expect(useConnection.getState().feed).toBe('live')
    expect(depthPolls).toEqual([])
    expect([...depthHeld.keys()]).toEqual(['NSE:HDFCBANK'])
    expect(level('bid', 0)).toEqual(['100', '1,742.05'])
    // and polling once more: the consumer registers, as before
    await act(() => useConnection.getState().set({ feed: 'polling' }))
    await pass(10)
    expect(depthPolls).toEqual(['NSE:HDFCBANK'])
  })

  test("under the header: the rested symbol's live price, large, and the day's change with its percentage in the day's colour, as its tile shows them and in the same 250 ms window (design 5.2; task 6b)", async () => {
    await open({ view: web([HDFC_FIRST]) })
    await answered()
    await pass(300)
    expect(text('wl-depth-price')).toBe('1,742.10')
    expect(text('wl-depth-change')).toBe('-7.90 (-0.45%)')
    expect(text('wl-depth-price')).toBe(text('wl-price-NSE-HDFCBANK'))
    expect(text('wl-depth-change')).toBe(text('wl-change-NSE-HDFCBANK'))
    expect(flat('wl-depth-price')).toMatchObject({
      fontSize: type.body,
      fontWeight: '700',
      color: tokens.dark.cardForeground,
    })
    expect(flat('wl-depth-change').color).toBe(dayText.dark.loss)
    // a tick: the tile and the panel move together, once the window ends
    await tick(HDFCBANK, { ltp: 1760 })
    await pass(250)
    expect(text('wl-depth-price')).toBe('1,760.00')
    expect(text('wl-depth-change')).toBe('+10.00 (+0.57%)')
    expect(text('wl-price-NSE-HDFCBANK')).toBe('1,760.00')
    expect(text('wl-change-NSE-HDFCBANK')).toBe('+10.00 (+0.57%)')
    expect(flat('wl-depth-change').color).toBe(dayText.dark.profit)
    // an index: its price and change too
    await cleanup()
    if (services) disposeServices(services)
    await open({ view: web([list('i', 'Indices', [NIFTY, RELIANCE])]) })
    await answered()
    await pass(300)
    expect(text('wl-depth-price')).toBe('24,112.95')
    expect(text('wl-depth-change')).toBe(text('wl-change-NSE_INDEX-NIFTY'))
    expect(flat('wl-depth-change').color).toBe(dayText.dark.profit)
  })

  test("a level's bid price and ask price are at least 16 dp apart, so they never read as one run of digits; each half is half the rest; a quantity of any size shows as at most two figures and its unit (task 6b)", async () => {
    await open({ view: web([HDFC_FIRST]) })
    await pass(300)
    await depthTick(HDFCBANK, {
      ...HDFC_TICK,
      depth: {
        buy: [
          { price: 1742.05, quantity: 99_950 },
          { price: 1742, quantity: 9_99_500 },
          { price: 1741.95, quantity: 999 },
        ],
        sell: [
          { price: 1742.15, quantity: 99_95_000 },
          { price: 1742.2, quantity: 1_234 },
          { price: 1742.25, quantity: 45_67_89_01_234 },
        ],
      },
    })
    await pass(300)
    const { panelInner } = watchlistLayout()
    expect(DEPTH_MIDDLE).toBeGreaterThanOrEqual(16)
    for (const i of [0, 1, 2, 3, 4]) {
      const row = flat(`wl-depth-level-${i}`)
      expect(row.columnGap ?? row.gap).toBe(DEPTH_MIDDLE)
    }
    expect(levelsDrawn('bid')).toEqual([0, 1, 2])
    for (const i of [0, 1, 2]) {
      expect(flat(`wl-depth-bid-${i}`).width).toBeCloseTo(depthHalf(panelInner.width), 6)
      expect(flat(`wl-depth-ask-${i}`).width).toBeCloseTo(depthHalf(panelInner.width), 6)
    }
    expect(2 * depthHalf(panelInner.width) + DEPTH_MIDDLE).toBeCloseTo(panelInner.width, 6)
    // fmtOi would say 100.0K, 10.00L and 100.0L here: too wide for the column
    expect(level('bid', 0)).toEqual(['1.0L', '1,742.05'])
    expect(level('bid', 1)).toEqual(['10L', '1,742.00'])
    expect(level('bid', 2)).toEqual(['999', '1,741.95'])
    expect(level('ask', 0)).toEqual(['1.0Cr', '1,742.15'])
    expect(level('ask', 1)).toEqual(['1.2K', '1,742.20'])
    expect(level('ask', 2)).toEqual(['99Cr', '1,742.25'])
  })

  test('while the lists load, the panel shows its empty frame (wl-depth-frame)', async () => {
    await open({ view: { kind: 'loading' } })
    await pass(1_000)
    expect(screen.getByTestId('wl-depth-frame')).toBeTruthy()
    expect(has('wl-depth')).toBe(false)
    // an empty frame: no sentence and nothing held
    expect(has('wl-depth-line')).toBe(false)
    expect(depthAcquired).toEqual([])
    await act(() => fake.set(web([HDFC_FIRST])))
    await pass(300)
    expect(has('wl-depth-frame')).toBe(false)
    expect(text('wl-depth-header')).toBe('HDFCBANK NSE')
    expect(depthAcquired).toEqual([{ exchange: 'NSE', symbol: 'HDFCBANK', mode: 3, depth: 5 }])
  })

  test('bid bars are trade.buy, ask bars trade.sell', async () => {
    await open({ view: web([HDFC_FIRST]) })
    await pass(300)
    await depthTick(HDFCBANK, HDFC_TICK)
    await pass(300)
    const { buy, sell } = tokens.trade.dark
    for (const i of [0, 1, 2, 3, 4]) {
      expect(flat(`wl-depth-bidbar-${i}`).backgroundColor).toBe(buy)
      expect(flat(`wl-depth-askbar-${i}`).backgroundColor).toBe(sell)
    }
    // Buy's share of the ratio bar is green, Sell's red (CLAUDE.md); the words over it are the
    // foreground, which reads at 16 sp (task 6b: trade.buy on white is 3.2:1, trade.sell on the
    // dark card 3.8:1)
    expect(flat('wl-depth-buy-label').color).toBe(tokens.dark.cardForeground)
    expect(flat('wl-depth-sell-label').color).toBe(tokens.dark.cardForeground)
    expect(flat('wl-depth-ratio-buy').backgroundColor).toBe(buy)
    expect(flat('wl-depth-ratio-sell').backgroundColor).toBe(sell)
  })

  test('all depth is released when the focus rests on a tab, and when the screen leaves the front; the panel then says what to do', async () => {
    await open({ view: web([HDFC_FIRST, BANKS]) })
    await pass(300)
    expect([...depthHeld.keys()]).toEqual(['NSE:HDFCBANK'])
    await focusOn('wl-tab-d')
    await pass(279)
    // only passing through: still held
    expect([...depthHeld.keys()]).toEqual(['NSE:HDFCBANK'])
    await pass(1)
    expect(depthHeld.size).toBe(0)
    expect(screen.getByTestId('wl-depth-frame')).toBeTruthy()
    expect(text('wl-depth-line')).toBe(DEPTH_COPY.none)
    // back down to a tile: held again once it rests
    await focusOn(tileId(HDFCBANK))
    await pass(300)
    expect([...depthHeld.keys()]).toEqual(['NSE:HDFCBANK'])
    await leaveFront()
    await pass(10)
    expect(depthHeld.size).toBe(0)
    expect(depthPolls).toEqual([])
    await backToFront()
    await pass(10)
    expect([...depthHeld.keys()]).toEqual(['NSE:HDFCBANK'])
  })

  test("with an empty shown list the panel shows its frame with a plain line that says how to fill the list, never a blank space or a symbol that is not there, and the hint stays true (the owner's one empty 'Watchlist'; task 6b)", async () => {
    await open({ view: web([list('w', 'Watchlist', [])]) })
    await pass(1_000)
    expect(text('wl-empty')).toBe(WATCHLIST_COPY.empty)
    expect(screen.getByTestId('wl-depth-frame')).toBeTruthy()
    expect(text('wl-depth-line')).toBe('Add symbols to this list on OpenAlgo web')
    expect(DEPTH_COPY.emptyList).toBe('Add symbols to this list on OpenAlgo web')
    expect(screen.queryByText(DEPTH_COPY.none)).toBeNull()
    expect(hint()).toBe('Back: return to chart')
    expect(depthAcquired).toEqual([])
    await cleanup()
    if (services) disposeServices(services)

    await open({ view: web([EMPTY, NIFTY50]) })
    await pass(1_000)
    expect(text('wl-depth-line')).toBe(DEPTH_COPY.emptyList)
    expect(hint()).toBe('Left/Right: lists · Back: return to chart')
    // the tab of a list with symbols: once it rests there, the panel asks for a symbol
    await focusOn('wl-tab-n50')
    await pass(300)
    expect(text('wl-depth-line')).toBe('Move to a symbol to see its market depth')
    expect(DEPTH_COPY.none).toBe('Move to a symbol to see its market depth')
    // and back on the empty list's tab, it says how to fill that list again
    await focusOn('wl-tab-empty')
    await pass(300)
    expect(text('wl-depth-line')).toBe(DEPTH_COPY.emptyList)
  })
})

describe('the depth panel reads from 3 m (Milestone 3, task 6b)', () => {
  test.each(['light', 'dark'] as const)(
    'in %s every word and number on the panel is at least 4.5:1 against it, in every state: a fall, a rise, an index, the closed line, the circuit and the frame',
    async (scheme) => {
      const c = tokens[scheme]
      jest.setSystemTime(SATURDAY)
      await open({
        view: web([list('r', 'Read', [HDFCBANK, RELIANCE, NIFTY]), EMPTY]),
        theme: scheme,
      })
      await answered()
      await pass(2_000)
      await answered()
      await depthTick(HDFCBANK, { ...HDFC_TICK, upper_circuit: 1927, lower_circuit: 1577 })
      await pass(300)
      const seen: string[] = []
      const reads = (root: string) => {
        const panel = screen.getByTestId(root)
        expect(StyleSheet.flatten(panel.props.style).backgroundColor).toBe(c.card)
        const texts = panel.queryAll((n) => n.type === 'Text')
        expect(texts.length).toBeGreaterThan(0)
        for (const n of texts) {
          const color = StyleSheet.flatten(n.props.style).color as string
          const words = textOf(n)
          seen.push(words)
          const ratio = Math.round(contrast(color, c.card) * 100) / 100
          expect({ words, color, ratio, reads: ratio >= 4.5 }).toEqual({
            words,
            color,
            ratio,
            reads: true,
          })
        }
      }
      // HDFCBANK falls: the closed line, the book, the totals, the stats and the circuit
      expect(text('wl-depth-line')).toBe('Market closed')
      expect(has('wl-depth-circuit')).toBe(true)
      expect(flat('wl-depth-change').color).toBe(dayText[scheme].loss)
      reads('wl-depth')
      // RELIANCE rises
      await focusOn(tileId(RELIANCE))
      await pass(300)
      await pass(2_000)
      await answered()
      expect(text('wl-depth-header')).toBe('RELIANCE NSE')
      expect(flat('wl-depth-change').color).toBe(dayText[scheme].profit)
      reads('wl-depth')
      // an index: its sentence in the levels' place
      await focusOn(tileId(NIFTY))
      await pass(300)
      expect(text('wl-depth-line')).toBe(DEPTH_COPY.index)
      reads('wl-depth')
      // the frame's sentences: the tabs, and an empty list
      await focusOn('wl-tab-r')
      await pass(300)
      expect(text('wl-depth-line')).toBe(DEPTH_COPY.none)
      reads('wl-depth-frame')
      await focusOn('wl-tab-empty')
      await pass(300)
      expect(text('wl-depth-line')).toBe(DEPTH_COPY.emptyList)
      reads('wl-depth-frame')
      // every kind of text was looked at
      for (const words of ['Buy', 'Sell', 'Open', 'Circuit', 'Market closed', DEPTH_COPY.index]) {
        expect(seen).toContain(words)
      }
      // the day's colours as text: 4.5:1 in both themes (light's trade green is 3.2:1 on white)
      for (const tone of [dayText[scheme].profit, dayText[scheme].loss]) {
        expect(contrast(tone, c.card)).toBeGreaterThanOrEqual(4.5)
      }
    },
  )
})

describe('the depth panel at any hour, with any broker (Milestone 3, task 6; Review Focus 4)', () => {
  test("feed live, no depth tick within 2,000 ms: exactly one POST /api/v1/depth; an empty book shows 'Your broker sends no depth for this symbol' and the quote's values; 20 s later still one POST", async () => {
    await open({
      view: web([HDFC_FIRST]),
      routes: { 'POST /api/v1/depth': depthReply(() => ({ buy: [], sell: [] })) },
    })
    expect(useConnection.getState().feed).toBe('live')
    await pass(300)
    await pass(1_900)
    expect(depthCalls()).toHaveLength(0)
    await pass(100)
    await answered()
    expect(depthCalls()).toHaveLength(1)
    expect(depthCalls()[0]?.body).toEqual({ symbol: 'HDFCBANK', exchange: 'NSE' })
    expect(text('wl-depth-line')).toBe('Your broker sends no depth for this symbol')
    // the quote's values stay
    expect(stats()).toMatchObject({
      open: '1,751.00',
      high: '1,755.00',
      low: '1,740.00',
      close: '1,750.00',
    })
    expect(levelsDrawn('bid')).toEqual([])
    await pass(20_000)
    expect(depthCalls()).toHaveLength(1)
    expect(depthPolls).toEqual([])
  })

  test('a WS tick of five price-0 levels: still one REST read at 2,000 ms, and no zero rows drawn', async () => {
    await open({ view: web([HDFC_FIRST]) })
    await pass(300)
    await depthTick(HDFCBANK, { ...HDFC_TICK, depth: { buy: ZERO_LEVELS, sell: ZERO_LEVELS } })
    await pass(300)
    expect(levelsDrawn('bid')).toEqual([])
    expect(levelsDrawn('ask')).toEqual([])
    // a padded tick is not an answer: no sentence yet
    expect(has('wl-depth-line')).toBe(false)
    await pass(1_700)
    await answered()
    expect(depthCalls()).toHaveLength(1)
    // the read's book shows
    expect(levelsDrawn('bid')).toEqual([0, 1, 2, 3, 4])
    expect(level('bid', 0)).toEqual(['100', '1,742.05'])
    await pass(20_000)
    expect(depthCalls()).toHaveLength(1)
  })

  test('a priced depth tick within 2,000 ms: no REST read while it has come', async () => {
    await open({ view: web([HDFC_FIRST]) })
    await pass(300)
    await pass(1_500)
    await depthTick(HDFCBANK, HDFC_TICK)
    await pass(20_000)
    expect(depthCalls()).toEqual([])
    expect(levelsDrawn('bid')).toEqual([0, 1, 2, 3, 4])
  })

  test("the REST depth read fails: 'Market depth could not be read', the quote's values stay, and resting on the tile again reads once more", async () => {
    let fail = true
    const warned = expectLog('warn', /\[watchlist\] could not read market depth/)
    await open({
      view: web([HDFC_FIRST]),
      routes: {
        'POST /api/v1/depth': (req) =>
          fail
            ? { status: 500, body: { status: 'error', message: 'down' } }
            : (depthReply() as (r: ScriptedRequest) => ScriptedReply)(req),
      },
    })
    await answered()
    await pass(2_000)
    expect(depthCalls()).toHaveLength(1)
    expect(warned.length).toBeGreaterThanOrEqual(1)
    expect(text('wl-depth-line')).toBe('Market depth could not be read')
    expect(DEPTH_COPY.readFailed).toBe('Market depth could not be read')
    expect(stats()).toMatchObject({ open: '1,751.00', close: '1,750.00' })
    // resting where it is: no second read
    await pass(10_000)
    expect(depthCalls()).toHaveLength(1)
    fail = false
    // the focus rests on another tile, then on HDFCBANK again
    await focusOn(tileId(INFY))
    await pass(300)
    await focusOn(tileId(HDFCBANK))
    await pass(300)
    expect(text('wl-depth-header')).toBe('HDFCBANK NSE')
    expect(has('wl-depth-line')).toBe(false)
    await pass(2_000)
    await answered()
    const hdfc = depthCalls().filter((c) => (c.body as Sym).symbol === 'HDFCBANK')
    expect(hdfc).toHaveLength(2)
    expect(has('wl-depth-line')).toBe(false)
    expect(levelsDrawn('bid')).toEqual([0, 1, 2, 3, 4])
  })

  test("feed polling: the depth comes from the polling engine's depth consumer (POST /api/v1/depth every 2,000 ms home), and stops on leaving", async () => {
    await open({ view: web([HDFC_FIRST]), live: false })
    expect(useConnection.getState().feed).toBe('polling')
    await pass(300)
    expect(depthPolls).toEqual(['NSE:HDFCBANK'])
    // mode 3 is held whatever the feed's state: the socket takes it when it comes back
    expect([...depthHeld.keys()]).toEqual(['NSE:HDFCBANK'])
    const at = Date.now()
    await pass(1_900)
    expect(depthCalls()).toHaveLength(0)
    await pass(200)
    expect(depthCalls()).toHaveLength(1)
    await pass(2_000)
    expect(depthCalls()).toHaveLength(2)
    await pass(2_000)
    expect(depthCalls()).toHaveLength(3)
    expect(Date.now() - at).toBeLessThan(6_200)
    expect(levelsDrawn('bid')).toEqual([0, 1, 2, 3, 4])
    // leaving the screen stops it
    await leaveFront()
    await pass(10)
    expect(depthPolls).toEqual([])
    const n = depthCalls().length
    await pass(10_000)
    expect(depthCalls()).toHaveLength(n)
  })

  test('feed reconnecting: the depth consumer is registered', async () => {
    await open({ view: web([HDFC_FIRST]) })
    await pass(300)
    expect(depthPolls).toEqual([])
    await act(() => sock?.serverClose(1006))
    await pass(10)
    expect(useConnection.getState().feed).toBe('reconnecting')
    expect(depthPolls).toEqual(['NSE:HDFCBANK'])
    expect([...depthHeld.keys()]).toEqual(['NSE:HDFCBANK'])
  })

  test('resting on HDFCBANK, the feed drops to polling: a depth consumer registers. Back to live: it unregisters, mode 3 is still held, and the 2,000 ms wait with at most one REST read runs again', async () => {
    await open({ view: web([HDFC_FIRST]) })
    await pass(300)
    await depthTick(HDFCBANK, HDFC_TICK)
    await pass(2_500)
    expect(depthCalls()).toEqual([])
    // the feed state, as the services set it from the socket's status (the hook's one input)
    await act(() => useConnection.getState().set({ feed: 'polling' }))
    await pass(10)
    expect(depthPolls).toEqual(['NSE:HDFCBANK'])
    // (the engine itself skips a symbol whose depth the socket still carries)
    await pass(4_100)
    const polled = depthCalls().length
    await act(() => useConnection.getState().set({ feed: 'live' }))
    await pass(10)
    expect(depthPolls).toEqual([])
    expect([...depthHeld.keys()]).toEqual(['NSE:HDFCBANK'])
    expect(depthAcquired).toHaveLength(1)
    await pass(1_980)
    expect(depthCalls()).toHaveLength(polled)
    await pass(20)
    await answered()
    expect(depthCalls()).toHaveLength(polled + 1)
    await pass(20_000)
    expect(depthCalls()).toHaveLength(polled + 1)
  })

  test("NSE:HDFCBANK at 18:00 IST, feed live, no tick: the panel shows the snapshot's open, high, low and prev close; an all-zero REST book gives 'Market closed' and no broker sentence", async () => {
    jest.setSystemTime(EVENING)
    await open({ view: web([HDFC_FIRST]), routes: { 'POST /api/v1/depth': ALL_ZERO } })
    await answered()
    await pass(2_000)
    await answered()
    expect(depthCalls()).toHaveLength(1)
    expect(text('wl-depth-line')).toBe('Market closed')
    expect(screen.queryByText(DEPTH_COPY.noDepth)).toBeNull()
    expect(stats()).toMatchObject({
      open: '1,751.00',
      high: '1,755.00',
      low: '1,740.00',
      close: '1,750.00',
    })
    expect(levelsDrawn('bid')).toEqual([])
    await pass(20_000)
    expect(depthCalls()).toHaveLength(1)
  })

  test("after the close, an all-zero REST depth read (the ALL_ZERO fixture) keeps the day's last Buy and Sell totals and their ratio bar, as it keeps the last prices (task 6b)", async () => {
    jest.setSystemTime(EVENING)
    await open({ view: web([HDFC_FIRST]), routes: { 'POST /api/v1/depth': ALL_ZERO } })
    await pass(300)
    // the day's last totals came with a tick whose book the broker padded (not an answer: the
    // read still goes)
    await depthTick(HDFCBANK, { ...HDFC_TICK, depth: { buy: ZERO_LEVELS, sell: ZERO_LEVELS } })
    await pass(300)
    expect(text('wl-depth-buy')).toBe('Buy 1.2L')
    await pass(1_700)
    await answered()
    expect(depthCalls()).toHaveLength(1)
    expect(text('wl-depth-buy')).toBe('Buy 1.2L')
    expect(text('wl-depth-sell')).toBe('Sell 90K')
    expect(flat('wl-depth-ratio-buy').flexGrow).toBeCloseTo(120 / 210, 6)
    expect(text('wl-depth-line')).toBe('Market closed')
  })

  test("after the close, feed polling: a poll of all zeros after one with the day's book keeps that book's totals (task 6b)", async () => {
    jest.setSystemTime(EVENING)
    const full = depthReply() as (r: ScriptedRequest) => ScriptedReply
    const zero = ALL_ZERO as (r: ScriptedRequest) => ScriptedReply
    let reads = 0
    await open({
      view: web([HDFC_FIRST]),
      live: false,
      routes: { 'POST /api/v1/depth': (req) => (reads++ === 0 ? full(req) : zero(req)) },
    })
    await pass(300)
    expect(depthPolls).toEqual(['NSE:HDFCBANK'])
    for (let i = 0; i < 30 && depthCalls().length < 3; i++) await pass(1_000)
    expect(depthCalls().length).toBeGreaterThanOrEqual(3)
    await pass(300)
    expect(text('wl-depth-buy')).toBe('Buy 1.5K')
    expect(text('wl-depth-sell')).toBe('Sell 1.2K')
    expect(levelsDrawn('bid')).toEqual([0, 1, 2, 3, 4])
  })

  test("on Saturday 11:00 IST the panel says 'Market closed' and keeps the last values", async () => {
    jest.setSystemTime(SATURDAY)
    await open({ view: web([HDFC_FIRST]) })
    await answered()
    await pass(2_000)
    await answered()
    expect(text('wl-depth-line')).toBe('Market closed')
    // the last book the broker gives stays, with its time
    expect(levelsDrawn('bid')).toEqual([0, 1, 2, 3, 4])
    expect(level('ask', 0)).toEqual(['400', '1,742.15'])
    expect(stats()).toMatchObject({ open: '1,751.00', close: '1,750.00' })
    expect(text('wl-depth-updated')).toMatch(/^Updated 11:00:0\d$/)
  })

  test("NSE:HDFCBANK at 11:00 IST on 2026-12-25 (the holidays fixture): 'Market closed', and the last values stay", async () => {
    jest.setSystemTime(HOLIDAY)
    await open({ view: web([HDFC_FIRST]) })
    await answered()
    await pass(2_000)
    await answered()
    // by the fixed hours alone NSE trades at 11:00 on a Friday: the server's calendar closes it
    expect(text('wl-depth-line')).toBe('Market closed')
    expect(levelsDrawn('bid')).toEqual([0, 1, 2, 3, 4])
    expect(stats()).toMatchObject({ open: '1,751.00', high: '1,755.00' })
  })

  test('MCX:CRUDEOIL19DEC26FUT at 18:00 IST is not closed: its depth shows', async () => {
    jest.setSystemTime(EVENING)
    await open({ view: web([list('m', 'MCX', [CRUDE, GOLD])]) })
    await answered()
    await depthTick(CRUDE, { ...HDFC_TICK, ltp: 6012, depth: bookAbout(6012) })
    await pass(300)
    expect(text('wl-depth-header')).toBe('CRUDEOIL FUT 19 Dec')
    expect(has('wl-depth-line')).toBe(false)
    expect(levelsDrawn('bid')).toEqual([0, 1, 2, 3, 4])
    expect(level('bid', 0)).toEqual(['100', '6,011.95'])
  })

  test('CRYPTO:BTCUSD on Saturday 11:00 IST is not closed', async () => {
    jest.setSystemTime(SATURDAY)
    await open({ view: web([list('c', 'Crypto', [BTC])]) })
    await answered()
    await depthTick(BTC, { ...HDFC_TICK, ltp: 91000, depth: bookAbout(91000) })
    await pass(300)
    expect(has('wl-depth-line')).toBe(false)
    expect(levelsDrawn('ask')).toEqual([0, 1, 2, 3, 4])
    expect(level('ask', 0)).toEqual(['400', '91,000.05'])
  })
})

describe("carried from task 4's review (Milestone 3, task 6)", () => {
  test("the screen's ticker lives with its effect: under StrictMode (cleanup, then setup again on the same screen) every tile still shows its ticks", async () => {
    await open({ view: web([NIFTY50]), strict: true })
    await answered()
    await pass(300)
    expect(text('wl-price-NSE-RELIANCE')).toBe('1,285.60')
    await tick(RELIANCE, { ltp: 1291.4 })
    await pass(300)
    expect(text('wl-price-NSE-RELIANCE')).toBe('1,291.40')
    await tick(INFY, { ltp: 1570 })
    await pass(300)
    expect(text('wl-price-NSE-INFY')).toBe('1,570.00')
  })

  test("the day's range bar's track reads from 3 m: a token at least 3:1 against the tile in light and dark, with the price's mark at least 3:1 against it", async () => {
    for (const scheme of ['dark', 'light'] as const) {
      expect({ scheme, track: contrast(outline[scheme], tokens[scheme].card) >= 3 }).toEqual({
        scheme,
        track: true,
      })
      expect({ scheme, mark: contrast(tokens[scheme].foreground, outline[scheme]) >= 3 }).toEqual({
        scheme,
        mark: true,
      })
      await open({ view: web([NIFTY50]), theme: scheme })
      await answered()
      await pass(300)
      expect(flat('wl-bar-NSE-RELIANCE').backgroundColor).toBe(outline[scheme])
      expect(flat('wl-mark-NSE-RELIANCE').backgroundColor).toBe(tokens[scheme].foreground)
      await cleanup()
      if (services) disposeServices(services)
      services = null
    }
  })

  test("the tabs' hint reads the focused tab's list as it is now: a refresh that empties or fills it changes the hint", async () => {
    await open({ view: web([NIFTY50, BANKS]) })
    await answered()
    await focusOn('wl-tab-n50')
    expect(hint()).toBe('OK or Down: symbols · Left/Right: lists · Back: return to chart')
    // the web emptied Nifty 50: same tab, no symbols to go down to
    await act(() => fake.set(web([list('n50', 'Nifty 50', []), BANKS])))
    await pass(20)
    expect(hint()).toBe('Left/Right: lists · Back: return to chart')
    // and filled it again
    await act(() => fake.set(web([NIFTY50, BANKS])))
    await pass(20)
    expect(hint()).toBe('OK or Down: symbols · Left/Right: lists · Back: return to chart')
  })

  test("a tab past the tabs' right edge scrolls fully in, with its grow's margin, and back at the left edge too; the content is inset at both ends", async () => {
    const rn = require('react-native') as typeof import('react-native')
    const scrollTo = jest.spyOn(rn.ScrollView.prototype, 'scrollTo')
    const lists = Array.from({ length: 8 }, (_, i) =>
      list(`l${i}`, `List number ${i}`, [at('NSE', `X${i}`)]),
    )
    await open({ view: web(lists) })
    await answered()
    const scroll = screen.getByTestId('wl-tabs-scroll')
    // the content's inset at both ends holds a 320 dp pill's grow
    const inset = StyleSheet.flatten(scroll.props.contentContainerStyle) as Record<string, number>
    expect(inset.paddingHorizontal).toBeGreaterThanOrEqual(windowInset(320, densePill.height).x)
    // laid out: a 600 dp window over pills 140 dp wide, 8 dp apart, from x = 8
    await fireEvent(scroll, 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 600, height: 38 } },
    })
    for (const [i] of lists.entries()) {
      await fireEvent(screen.getByTestId(`wl-place-l${i}`), 'layout', {
        nativeEvent: { layout: { x: 8 + i * 148, y: 1, width: 140, height: 36 } },
      })
    }
    scrollTo.mockClear()
    // List 4 ends at 8 + 4 * 148 + 140 = 740: past the window's 600
    await focusOn('wl-tab-l4')
    const grow = windowInset(140, densePill.height).x
    expect(grow).toBe(4)
    expect(scrollTo).toHaveBeenLastCalledWith({ x: 740 + grow - 600, animated: true })
    // the window now shows 144 to 744
    await fireEvent(scroll, 'scroll', { nativeEvent: { contentOffset: { x: 144, y: 0 } } })
    scrollTo.mockClear()
    // List 3 (452 to 592) is inside with its grow: no scroll
    await focusOn('wl-tab-l3')
    expect(scrollTo).not.toHaveBeenCalled()
    // List 0 (8 to 148) starts before the window: scrolled in with its grow at the left
    await focusOn('wl-tab-l0')
    expect(scrollTo).toHaveBeenLastCalledWith({ x: 8 - grow, animated: true })
  })

  test('in the light theme the loading tile frames, the panel and a tile with no change yet are visible: each edge is a token at least 3:1 against the background, in light and dark', async () => {
    for (const scheme of ['light', 'dark'] as const) {
      expect({ scheme, edge: contrast(outline[scheme], tokens[scheme].background) >= 3 }).toEqual({
        scheme,
        edge: true,
      })
      // the snapshot never comes, so a tile has no direction yet
      await open({
        view: { kind: 'loading' },
        theme: scheme,
        routes: { 'POST /api/v1/multiquotes': () => new Promise<ScriptedReply>(() => {}) },
      })
      for (const i of [0, 4, 8]) {
        const edge = flat(`wl-frame-${i}-edge`)
        expect({ i, color: edge.borderColor, width: edge.borderWidth }).toEqual({
          i,
          color: outline[scheme],
          width: 1,
        })
      }
      const frame = flat('wl-depth-frame')
      expect([frame.borderColor, frame.borderWidth]).toEqual([outline[scheme], 1])
      // the lists arrive; before any quote a tile has no direction, and its edge is the same
      await act(() => fake.set(web([list('slow', 'Slow', [at('NSE', 'UNSEEDED')])])))
      await pass(20)
      expect(flat('wl-edge-NSE-UNSEEDED').borderColor).toBe(outline[scheme])
      await pass(300)
      const panel = flat('wl-depth')
      expect([panel.borderColor, panel.borderWidth]).toEqual([outline[scheme], 1])
      await cleanup()
      if (services) disposeServices(services)
      services = null
    }
  })
})
