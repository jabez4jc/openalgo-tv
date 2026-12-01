// The watchlist (Milestone 3, task 4; TV design 5.2; Review Focus 2, 3, 4 and 5): the web's lists
// as tabs, the shown list as live tiles three to a row, windowed a row at a time, each newly mounted
// row seeded by one `multiquotes` read, the shown list switched once the focus rests on a tab, and OK
// on a tile opening that symbol in the chart's active pane. It runs over the real services container
// (its feed, polling and tick store) on a fake OpenAlgo and a fake socket; the lists come from the
// screens' fake, which the test drives by hand. Every case pins the clock (Global Constraints).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native'
import { type ComponentProps, Profiler } from 'react'
import { AppState, BackHandler, StyleSheet } from 'react-native'
import { z } from 'zod'
import WatchlistRoute from '~/app/(app)/watchlist'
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
import { focus, tokens } from '~/ui/tokens'
import { expectLog, keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import type { Route, ScriptedReply, ScriptedRequest } from '../../../test/helpers/fakeFetch'
import { AUTH_OK, type FakeSocket } from '../../../test/helpers/fakeSocket'
import { type FakeWatchlists, fakeWatchlists } from '../../../test/helpers/fakeWatchlists'
import { seedSignedIn } from '../../../test/helpers/signedIn'
import { WATCHLIST_COPY, WATCHLIST_HINT } from './copy'
import * as model from './model'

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

let services: Services | null = null
let calls: ScriptedRequest[] = []
let sock: FakeSocket | null = null
let backs: Array<() => boolean | null | undefined> = []
let fake: FakeWatchlists
/** Each mode-2 quote acquired, as `EX:SYM`, in order. */
let acquired: string[] = []
/** The quotes held now, by key, with how many holds each. */
let held = new Map<string, number>()
/** The most quotes held at any moment. */
let mostHeld = 0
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
  } = {},
) {
  const live = o.live ?? true
  const s = await seedSignedIn({
    routes: { 'POST /api/v1/multiquotes': multiquotes, ...o.routes },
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
    if (r.mode === 2) acquired.push(k)
    held.set(k, (held.get(k) ?? 0) + 1)
    mostHeld = Math.max(mostHeld, held.size)
    const release = acquire(r)
    let done = false
    return () => {
      if (done) return
      done = true
      const n = (held.get(k) ?? 1) - 1
      if (n === 0) held.delete(k)
      else held.set(k, n)
      release()
    }
  })
  fake = fakeWatchlists(o.view ?? web([NIFTY50]), o.shown ?? null)
  await render(
    <ServicesProvider value={svc}>
      <WatchlistsContext.Provider value={fake}>
        <WatchlistRoute />
      </WatchlistsContext.Provider>
    </ServicesProvider>,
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

/** The lines every case makes: each request's and the feed's. */
const HARNESS_LOGS = {
  info: / INFO \[(http\] [\w/]+ (\d{3}|failed|timeout) \d+ms|ws\] (state \w+|closed \d+))$/,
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
    sock?.serverClose(1006)
    await pass(2_000)
    expect(s.ws.sockets.length).toBe(before + 1)
    wsOpen?.('')
    sock?.serverOpen()
    sock?.serverSend(AUTH_OK)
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
    expect(screen.getByTestId('wl-panel')).toBeTruthy()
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
    // out of the front, no tile holds a quote
    expect(held.size).toBe(0)
    await act(() => {
      mockFocus.on = true
      for (const fn of mockFocus.subs) fn()
    })
    await pass(10)
    expect(mockAwake.on.has('openalgo-tv-watchlist')).toBe(true)
  })

  test('no focusable element names Buy, Sell or an order', async () => {
    await open({ view: web([NIFTY50, BANKS, FNO], 'stale') })
    await answered()
    const focusable = screen.container.queryAll(
      (n) => typeof n.props.onFocus === 'function' && n.props.focusable !== false,
    )
    expect(focusable.length).toBeGreaterThan(5)
    for (const n of focusable) {
      const words = textOf(n)
      expect({ words, order: /\b(buy|sell|order)/i.test(words) }).toEqual({ words, order: false })
    }
    // and nothing on the screen is a ticket
    expect(JSON.stringify(screen.toJSON())).not.toMatch(/\b(Buy|Sell|BUY|SELL)\b/)
  })

  test('the empty frame of the panel stays until the depth panel comes', async () => {
    await open({ view: web([NIFTY50]) })
    expect(screen.getByTestId('wl-panel')).toBeTruthy()
    expect(WATCHLIST_COPY.empty).toBe('This list is empty on OpenAlgo web')
  })
})
