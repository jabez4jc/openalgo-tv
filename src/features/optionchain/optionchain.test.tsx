// The option chain at TV size (Milestone 3, task 8; TV design 5.4, the UX bar 5.0; Review Focus 1
// and 5): `/optionchain`, pushed over the chart from the bottom row's Option chain. The header (the
// underlying, the live spot, the view), the expiry row, the ladder of 21 strikes with the spot row,
// windowed 7 rows at a time, the footer and the hint line. OK on a leg opens it in the chart's
// active pane. It runs over the real services container (its feed, polling and tick store) on a
// fake OpenAlgo and a fake socket; the web's lists come from the screens' fake. Every case pins the
// clock (Global Constraints): no result depends on the hour CI runs at.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native'
import type { ComponentProps, ReactNode } from 'react'
import { AppState, BackHandler, StyleSheet, TVEventHandler } from 'react-native'
import OptionChainRoute from '~/app/(app)/optionchain'
import { PREFS_DEFAULTS, usePrefs } from '~/core/config/prefs'
import { ApiError, userMessage } from '~/core/http/errors'
import type { PollConsumer } from '~/core/realtime/polling'
import type { SubRequest } from '~/core/realtime/subscriptions'
import * as ticker from '~/core/realtime/ticker'
import { useConnection } from '~/core/services/connection'
import {
  createServices,
  disposeServices,
  type Services,
  ServicesProvider,
} from '~/core/services/services'
import {
  type WatchItem,
  WatchlistsContext,
  type WatchlistsView,
  type WebList,
} from '~/core/watchlists/contract'
import { pickForChart } from '~/features/chart'
import { type ChainLeg, OptionChainSchema } from '~/market/options/schemas'
import { fmtOi, fmtPrice, fmtSigned } from '~/ui/format'
import { buildTheme, ThemeProvider } from '~/ui/theme'
import { dayText, ladder as ladderTokens, type as size, tokens } from '~/ui/tokens'
import { CONTENT } from '~/ui/tv/box'
import { chainReply } from '../../../test/helpers/chains'
import { expectLog, keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import type { Route, ScriptedReply, ScriptedRequest } from '../../../test/helpers/fakeFetch'
import { fakeKeyboard } from '../../../test/helpers/fakeKeyboard'
import { AUTH_OK, type FakeSocket, PONG } from '../../../test/helpers/fakeSocket'
import { type FakeWatchlists, fakeWatchlists } from '../../../test/helpers/fakeWatchlists'
import { seedSignedIn } from '../../../test/helpers/signedIn'
import { flexRow, textWidth, textWidthAtMost } from '../../../test/helpers/textWidth'
import * as cells from './cells'
import { CHAIN_COPY, CHAIN_HINT } from './copy'
import { TIZEN_TV_FIT, TIZEN_TV_SIDES, TV_FIT } from './layout'
import { GREEK_DP, OPTION_CHAIN_KEEP_AWAKE_TAG } from './model'
import { FOCUS_THEN_KEY_MS } from './OptionChainScreen'
import * as chainHook from './useOptionChain'

jest.mock('~/features/chart', () => ({ pickForChart: jest.fn() }))
/** Tizen's screen size, as Settings sets it; null as on Android TV, which has none. */
const mockScreen: { size: 'tv' | 'monitor' | null } = { size: null }
jest.mock('~/ui/tv/screenSize', () => ({
  useScreenSize: () =>
    mockScreen.size === null ? null : { size: mockScreen.size, switchTo: () => {} },
}))

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
}
const mockParams: { current: Record<string, string | undefined> } = { current: {} }
const mockFocus = { on: true, subs: new Set<() => void>() }
jest.mock('expo-router', () => {
  const { useSyncExternalStore } = require('react')
  return {
    useRouter: () => mockRouter,
    useLocalSearchParams: () => mockParams.current,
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
const WS_URL = 'ws://192.168.1.6:8765'
const EXPIRIES = ['02-DEC-26', '09-DEC-26', '30-DEC-26']
/** The chain's spot: the ATM strike is 24550, with the spot's row just above 24600. */
const SPOT = 24567.8

const at = (exchange: string, symbol: string): WatchItem => ({ exchange, symbol })
const list = (id: string, name: string, items: WatchItem[]): WebList => ({ id, name, items })
const web = (lists: WebList[]): WatchlistsView => ({
  kind: 'lists',
  source: 'web',
  lists,
  note: null,
})
const MINE = list('mine', 'Mine', [
  at('NSE', 'HDFCBANK'),
  at('NFO', 'NIFTY02DEC2626000CE'),
  at('MCX', 'CRUDEOIL19DEC26FUT'),
  at('CRYPTO', 'BTCUSD'),
  at('NFO', 'HDFCBANK30DEC26FUT'),
])

const ok = (body: unknown): ScriptedReply => ({ status: 200, body })
const success = (data: unknown) => ok({ status: 'success', data })
const serverError: ScriptedReply = { status: 500, body: { status: 'error', message: 'boom' } }
const searchRow = (symbol: string, exchange: string) => ({
  symbol,
  exchange,
  name: symbol,
  token: '1',
  instrumenttype: 'EQ',
})

/** The fake OpenAlgo's option routes, as the case sets them. */
const oa = {
  expiries: {} as Record<string, string[] | 'fail' | 'hold'>,
  /** The spot every chain read is built around: a move of 50 shifts the strikes by one. */
  spot: SPOT,
  /** `hold`: each chain reply waits in `chainHeld` for the case to release it; `empty`: no strikes. */
  chain: 'ok' as 'ok' | 'fail' | 'hold' | 'empty',
  chainHeld: [] as (() => void)[],
  search: {} as Record<string, unknown[] | 'fail'>,
  /** Each chain read's LTPs are bumped by its count, so two reads tell apart. */
  reads: 0,
  held: [] as (() => void)[],
  /** Legs the chain lists no contract for, as `<strike>:ce` or `<strike>:pe`. */
  noLeg: new Set<string>(),
}

const ROUTES: Record<string, Route> = {
  // the chart's sources useMarketOpen reads: no rows, so the server's default hours
  'POST /api/v1/intervals': success({ minutes: ['1m'] }),
  'POST /api/v1/market/holidays': success([]),
  'POST /api/v1/market/timings': success([]),
  'POST /api/v1/expiry': async (req) => {
    const symbol = String((req.body as { symbol: string }).symbol)
    const l = oa.expiries[symbol] ?? []
    if (l === 'fail') return serverError
    if (l === 'hold') {
      await new Promise<void>((release) => oa.held.push(release))
      return success(EXPIRIES)
    }
    return success(l)
  },
  'POST /api/v1/optionchain': async (req) => {
    const b = req.body as { underlying: string; expiry_date: string }
    if (oa.chain === 'fail') return serverError
    if (oa.chain === 'hold') await new Promise<void>((release) => oa.chainHeld.push(release))
    const body = chainReply({
      underlying: b.underlying,
      expiry: b.expiry_date,
      spot: oa.spot,
      bump: oa.reads++,
      greeks: true,
    })
    if (oa.chain === 'empty') body.chain = []
    for (const row of body.chain as { strike: number; ce: unknown; pe: unknown }[]) {
      if (oa.noLeg.has(`${row.strike}:ce`)) row.ce = null
      if (oa.noLeg.has(`${row.strike}:pe`)) row.pe = null
    }
    return ok(body)
  },
  'POST /api/v1/search': (req) => {
    const found = oa.search[String((req.body as { query: string }).query)] ?? []
    return found === 'fail' ? serverError : success(found)
  },
  'POST /api/v1/multiquotes': (req) => {
    const symbols = (req.body as { symbols: { symbol: string; exchange: string }[] }).symbols
    return ok({
      status: 'success',
      results: symbols.map((s) => ({ ...s, data: { ltp: SPOT, prev_close: SPOT - 120 } })),
    })
  },
}

let services: Services | null = null
let calls: ScriptedRequest[] = []
let sock: FakeSocket | null = null
let backs: Array<() => boolean | null | undefined> = []
/** Every remote key listener (useTVEventHandler), as Android keeps them. */
let keys: Array<(e: { eventType: string; eventKeyAction?: number }) => void> = []
let fake: FakeWatchlists
/** The quotes held now, `EX:SYM` by mode, with how many holds each. */
let held = new Map<string, number>()
/** The most mode-1 quotes held at any moment. */
let mostLegs = 0
/** Each polling consumer registered: its kind, and its keys for a quotes one. */
let registered: string[] = []

const pass = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms)
  })
/** A request goes out and its reply lands (the read lane may wait a moment for its bucket). */
const answered = () => pass(1_000)
const legsHeld = () => [...held.keys()].filter((k) => k.startsWith('1:'))

async function open(
  o: {
    params?: Record<string, string>
    live?: boolean
    view?: WatchlistsView
    shown?: string | null
    at?: number
    /** The theme the trader chose; the app's default (dark) when not given. */
    scheme?: 'light' | 'dark'
  } = {},
) {
  if (o.at !== undefined) jest.setSystemTime(o.at)
  if (o.scheme !== undefined) usePrefs.setState({ ...PREFS_DEFAULTS, theme: o.scheme })
  const themed = (children: ReactNode) =>
    o.scheme === undefined ? children : <ThemeProvider>{children}</ThemeProvider>
  const live = o.live ?? true
  const s = await seedSignedIn({ routes: ROUTES, ...(live ? { wsUrl: WS_URL } : {}) })
  calls = s.fake.fetch.calls
  const svc = createServices(s.profile, { ...s.platform, onSignedOut: () => {} })
  services = svc
  const started = svc.lifecycle.coldStart()
  await pass(10)
  await started
  if (live) {
    const ws = s.ws.last()
    sock = ws
    ws.serverOpen()
    ws.serverSend(AUTH_OK)
    // the server answers the feed's pings, so a case can let minutes pass on a live feed
    const send = ws.send.bind(ws)
    ws.send = (data: string) => {
      send(data)
      if ((JSON.parse(data) as { action?: string }).action === 'ping') {
        queueMicrotask(() => ws.serverSend(PONG))
      }
    }
    await pass(0)
  }
  const acquire = svc.realtime.acquire
  jest.spyOn(svc.realtime, 'acquire').mockImplementation((r: SubRequest) => {
    const k = `${r.mode}:${r.exchange}:${r.symbol}`
    held.set(k, (held.get(k) ?? 0) + 1)
    mostLegs = Math.max(mostLegs, legsHeld().length)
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
  const register = svc.polling.register
  jest.spyOn(svc.polling, 'register').mockImplementation((c: PollConsumer, active) => {
    registered.push(c.kind === 'quotes' ? `quotes:${c.keys().join(',')}` : c.kind)
    return register(c, active)
  })
  mockParams.current = o.params ?? { exchange: 'NSE_INDEX', symbol: 'NIFTY' }
  fake = fakeWatchlists(o.view ?? web([MINE]), o.shown ?? 'mine')
  const view = await render(
    <ServicesProvider value={svc}>
      <WatchlistsContext.Provider value={fake}>
        {themed(<OptionChainRoute />)}
      </WatchlistsContext.Provider>
    </ServicesProvider>,
  )
  await answered()
  return { s, svc, view }
}

const textOf = (n: unknown): string =>
  typeof n === 'string' ? n : ((n as { children?: unknown[] }).children ?? []).map(textOf).join('')
const text = (id: string) => textOf(screen.getByTestId(id))
const flat = (id: string) =>
  StyleSheet.flatten(screen.getByTestId(id).props.style) as Record<string, unknown>
const preferred = (id: string) => screen.getByTestId(id).props.hasTVPreferredFocus === true
const preferredNow = () =>
  screen.queryAllByTestId(/^oc-/).filter((n) => n.props.hasTVPreferredFocus === true)
/**
 * Every element made with the TV's preferred focus, as testIDs. On the TV each one asks for the
 * focus as it is made; an element asked for keeps its flag until it is made again.
 */
const preferredIds = () => preferredNow().map((n) => String(n.props.testID))
/** The elements made preferred since `before` was taken: what asked for the focus meanwhile. */
const askedSince = (before: Set<unknown>) =>
  preferredNow()
    .filter((n) => !before.has(n))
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
/** A key of the remote, down then up, as Android sends it to every JS listener. */
const remote = (key: 'up' | 'down' | 'left' | 'right' | 'select') =>
  act(() => {
    for (const action of [0, 1])
      for (const k of [...keys]) k({ eventType: key, eventKeyAction: action })
  })
/** A move of the remote: its key, then the focus arriving where it went. */
const move = async (key: 'up' | 'down' | 'left' | 'right', id: string) => {
  await remote(key)
  await focusOn(id)
}
const hint = () => text('oc-hint')
/** The legs mounted, as their testIDs. */
const legs = () =>
  screen.queryAllByTestId(/^oc-(ce|pe)-\d+(_\d+)?$/).map((n) => String(n.props.testID))
/** The ladder rows mounted, by item index. */
const mountedRows = () =>
  screen
    .queryAllByTestId(/^oc-ladder-row-\d+$/)
    .map((n) => Number(String(n.props.testID).replace('oc-ladder-row-', '')))
    .sort((a, b) => a - b)
/** The ladder rows inside the clip view: those the trader sees. */
const shownRows = () => {
  const clip = flat('oc-ladder')
  return mountedRows().filter((r) => {
    const top = flat(`oc-ladder-row-${r}`).top as number
    return top >= 0 && top < (clip.height as number)
  })
}
/** The item index of the ladder row holding `id`. */
type El = ReturnType<typeof screen.getByTestId>
/** The index in `pattern` of the row of a windowed list holding `id`. */
const rowIn = (id: string, pattern: RegExp): number => {
  let n: El | null = screen.getByTestId(id)
  while (n !== null) {
    const m = pattern.exec(String(n.props.testID ?? ''))
    if (m) return Number(m[1])
    n = n.parent
  }
  throw new Error(`${id} is in no row of ${pattern}`)
}
const rowOf = (id: string): number => rowIn(id, /^oc-ladder-row-(\d+)$/)
/** The legs that ask for the focus as they are made. */
const legsPreferred = () => preferredIds().filter((id) => /^oc-(ce|pe)-/.test(id))
/**
 * What the ladder's focus guide was last handed as its destinations (`undefined` for none, which
 * leaves Android's as they were). On a TV the guide sends them to Android by a command, never as a
 * prop, so the guide is spied where the screen reads it: react-native's getter (an import's
 * namespace is a copy of its getters), as the chart's and the watchlist's tests do.
 */
function watchLadderGuide(): () => readonly unknown[] | undefined {
  const rn = require('react-native') as typeof import('react-native')
  const Guide = rn.TVFocusGuideView
  let last: readonly unknown[] | undefined
  const spy = (p: ComponentProps<typeof Guide>) => {
    if (p.testID === 'oc-ladder-guide') last = p.destinations ? [...p.destinations] : undefined
    return <Guide {...p} />
  }
  // react-native exports it through a getter; typed as a plain value so the getter can be spied
  type Getter = { TVFocusGuideView: { component: typeof spy } }
  jest
    .spyOn(rn as unknown as Getter, 'TVFocusGuideView', 'get')
    .mockReturnValue(spy as unknown as Getter['TVFocusGuideView'])
  return () => last
}
/**
 * A destination as a case reads it (the views are too big to print): its testID, and whether it is
 * the view mounted under that testID now. Android finds no view for a tag that has left the tree,
 * and the guide then takes no focus at all. A ref holds the test renderer's View (a component over
 * the element a query finds), so the element's fiber is walked up to it.
 */
type Fiberish = { return: Fiberish | null; stateNode: unknown }
const destOf = (d: unknown) => {
  const id = String((d as { props?: { testID?: unknown } }).props?.testID)
  let mounted = false
  const el = screen.queryByTestId(id)
  for (let f = (el?.unstable_fiber ?? null) as Fiberish | null; f !== null; f = f.return) {
    if (f.stateNode === d) mounted = true
  }
  return { id, mounted }
}
const chainCalls = () => calls.filter((c) => c.url.endsWith('/api/v1/optionchain'))
const expiryCalls = () => calls.filter((c) => c.url.endsWith('/api/v1/expiry'))
/** The reply the fake sends for NIFTY `expiry` around `spot`, as the app parses it. */
const replyOf = (o: { expiry?: string; spot?: number; bump?: number } = {}) =>
  OptionChainSchema.parse(
    chainReply({
      underlying: 'NIFTY',
      expiry: o.expiry ?? '02DEC26',
      spot: o.spot ?? SPOT,
      bump: o.bump ?? 0,
      greeks: true,
    }),
  )
const legOf = (strike: number, side: 'ce' | 'pe', o: Parameters<typeof replyOf>[0] = {}) => {
  const leg = replyOf(o).chain.find((r) => r.strike === strike)?.[side]
  if (!leg) throw new Error(`no ${side} at ${strike}`)
  return leg as ChainLeg
}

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
  for (const fn of [mockRouter.back, mockRouter.push, mockRouter.replace]) fn.mockClear()
  mockRouter.canGoBack.mockClear()
  mockRouter.canGoBack.mockImplementation(() => true)
  ;(pickForChart as jest.Mock).mockClear()
  mockFocus.on = true
  mockAwake.on.clear()
  oa.expiries = { NIFTY: EXPIRIES, RELIANCE: EXPIRIES, HDFCBANK: EXPIRIES, CRUDEOIL: EXPIRIES }
  oa.spot = SPOT
  oa.chain = 'ok'
  oa.chainHeld = []
  oa.search = {}
  oa.reads = 0
  oa.held = []
  oa.noLeg = new Set()
  held = new Map()
  mostLegs = 0
  registered = []
  sock = null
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
  usePrefs.setState(PREFS_DEFAULTS)
  if (realCurrentState) Object.defineProperty(AppState, 'currentState', realCurrentState)
})

describe('the chain', () => {
  test('from NSE_INDEX:NIFTY: NIFTY on NFO, the nearest expiry, 21 strikes with the spot row, the ATM row centred, and the ATM call focused', async () => {
    await open({ params: { exchange: 'NSE_INDEX', symbol: 'NIFTY' } })
    expect(screen.getByTestId('oc-screen')).toBeTruthy()
    expect(text('oc-underlying')).toBe('Underlying: NIFTY')
    expect(expiryCalls().map((c) => c.body)).toEqual([
      { symbol: 'NIFTY', exchange: 'NFO', instrumenttype: 'options' },
    ])
    expect(chainCalls().map((c) => c.body)).toEqual([
      {
        underlying: 'NIFTY',
        exchange: 'NFO',
        expiry_date: '02DEC26',
        // TV size: 3 strikes either side, the 7 strikes the 7 rows hold
        strike_count: 3,
        with_greeks: true,
      },
    ])
    // the expiry row, nearest first, the shown one marked
    const pills = screen.queryAllByTestId(/^oc-expiry-\d\d[A-Z]{3}\d\d$/)
    expect(pills.map((n) => String(n.props.testID))).toEqual([
      'oc-expiry-02DEC26',
      'oc-expiry-09DEC26',
      'oc-expiry-30DEC26',
    ])
    expect(text('oc-expiry-02DEC26')).toBe('02 Dec · 1d')
    expect(text('oc-expiry-30DEC26')).toBe('30 Dec · 29d')
    // 21 strikes and the spot's row: 22 items; the ATM row (24550, item 10) in the middle of 7
    expect(TV_FIT.rows).toBe(7)
    expect(shownRows()).toEqual([7, 8, 9, 10, 11, 12, 13])
    expect(rowOf('oc-ce-24550')).toBe(10)
    expect(rowOf('oc-spot-row')).toBe(11)
    expect(text('oc-spot-row')).toContain(fmtPrice(SPOT))
    expect(screen.queryAllByTestId(/^oc-atm-/).map((n) => String(n.props.testID))).toEqual([
      'oc-atm-24550',
    ])
    // the rows shown and one either side are mounted
    expect(mountedRows()).toEqual([6, 7, 8, 9, 10, 11, 12, 13, 14])
    // the ATM call has the first focus, and nothing else asks for it
    expect(preferredIds()).toEqual(['oc-ce-24550'])
    await focusOn('oc-ce-24550')
    expect(hint()).toBe(CHAIN_HINT.leg)
    // down to the last strike, a row at a time: 21 strikes, the last at item 21, nothing after it
    for (let strike = 24600; strike <= 25050; strike += 50) await focusOn(`oc-ce-${strike}`)
    expect(rowOf('oc-ce-25050')).toBe(21)
    expect(shownRows()).toEqual([15, 16, 17, 18, 19, 20, 21])
    expect(mountedRows()).toEqual([14, 15, 16, 17, 18, 19, 20, 21])
    // and up to the first
    for (let strike = 25000; strike >= 24050; strike -= 50) await focusOn(`oc-pe-${strike}`)
    expect(rowOf('oc-pe-24050')).toBe(0)
    expect(shownRows()).toEqual([0, 1, 2, 3, 4, 5, 6])
  })

  test('the header names the underlying, its live spot and the view; the footer says PCR, the OI and the time read', async () => {
    await open()
    expect(text('oc-view')).toBe('View: Prices')
    expect(text('oc-spot')).toBe(fmtPrice(SPOT))
    const r = replyOf()
    const ce = r.chain.reduce((sum, row) => sum + (row.ce?.oi ?? 0), 0)
    const pe = r.chain.reduce((sum, row) => sum + (row.pe?.oi ?? 0), 0)
    expect(text('oc-footer')).toBe(
      `PCR ${fmtPrice(pe / ce)} · CE OI ${fmtOi(ce)} · PE OI ${fmtOi(pe)} · Updated 10:42:13`,
    )
  })

  // 20 sp change text needs 4.5:1: light's trade green is 3.2:1 on white. One day colour app-wide,
  // the tile's, the depth panel's and the header's (final review (j)).
  test("the header spot's change is in the day text colour, 4.5:1 in light", async () => {
    await open({ scheme: 'light' })
    const words = text('oc-spot-change')
    expect(words.startsWith('+')).toBe(true)
    expect(flat('oc-spot-change').color).toBe(dayText.light.profit)
  })

  test("feed live: only mounted rows' legs hold mode-1 quotes (at most 18), and leaving releases all and stops the poll", async () => {
    const { svc, view } = await open()
    // 9 rows mounted, one of them the spot's: 8 strikes, 16 legs, each held once at mode 1
    const mounted = legs()
    expect(mounted).toHaveLength(16)
    expect(legsHeld().sort()).toEqual(
      mounted
        .map((id) => {
          const [, side, strike] = /^oc-(ce|pe)-(\d+)$/.exec(id) as RegExpExecArray
          return `1:NFO:NIFTY02DEC26${strike}${side?.toUpperCase()}`
        })
        .sort(),
    )
    // the spot is live at mode 2 on the underlying the chain names
    expect(held.get('2:NSE_INDEX:NIFTY')).toBe(1)
    // the legs hold no polling consumer of their own: the chain's poll and the spot's quote only
    expect(registered.sort()).toEqual(['custom', 'quotes:NSE_INDEX:NIFTY'])
    // a tick on a leg: its LTP and its change follow it
    const leg = legOf(24550, 'ce')
    await act(() => {
      sock?.serverSend({
        type: 'market_data',
        symbol: leg.symbol,
        exchange: 'NFO',
        mode: 1,
        data: { ltp: 199.95 },
      })
    })
    await pass(300)
    expect(text('oc-ce-24550-ltp')).toBe('199.95')
    expect(text('oc-ce-24550-change')).toBe(fmtSigned(199.95 - leg.prev_close))
    // the feed not live: the legs show the chain's values, never a tick from before
    await act(() => useConnection.getState().set({ feed: 'reconnecting' }))
    await pass(20)
    expect(text('oc-ce-24550-ltp')).toBe(fmtPrice(leg.ltp))
    await act(() => useConnection.getState().set({ feed: 'live' }))
    await pass(20)
    expect(text('oc-ce-24550-ltp')).toBe('199.95')
    // down through the strikes: the window moves, never more than 18 legs held
    for (let strike = 24600; strike <= 25050; strike += 50) await focusOn(`oc-ce-${strike}`)
    expect(mostLegs).toBeLessThanOrEqual(18)
    expect(legsHeld().length).toBe(legs().length)
    // the chain is read every 30,000 ms while live
    const reads = chainCalls().length
    await pass(30_000)
    expect(chainCalls().length).toBe(reads + 1)
    // leaving: every quote released, and the poll stops
    await view.unmount()
    expect(held.size).toBe(0)
    expect(svc.polling.stats().consumers).toBe(0)
    await pass(60_000)
    expect(chainCalls().length).toBe(reads + 1)
  })

  test("feed polling: the legs register no polling consumer and show the chain poll's LTP", async () => {
    await open({ live: false })
    expect(useConnection.getState().feed).not.toBe('live')
    // the chain's poll and the spot's quote only
    expect(registered.sort()).toEqual(['custom', 'quotes:NSE_INDEX:NIFTY'])
    expect(text('oc-ce-24550-ltp')).toBe(fmtPrice(legOf(24550, 'ce').ltp))
    // the poll at the home rate: 5,000 ms, and the legs show its LTP
    await pass(5_000)
    expect(chainCalls()).toHaveLength(2)
    expect(text('oc-ce-24550-ltp')).toBe(fmtPrice(legOf(24550, 'ce', { bump: 1 }).ltp))
    expect(registered.sort()).toEqual(['custom', 'quotes:NSE_INDEX:NIFTY'])
  })

  test('OK on a call: pickForChart({exchange: NFO, symbol: <its symbol>}) and router.back() once', async () => {
    await open()
    await focusOn('oc-ce-24550')
    await fireEvent.press(screen.getByTestId('oc-ce-24550'))
    await fireEvent.press(screen.getByTestId('oc-ce-24550'))
    await pass(20)
    expect(pickForChart).toHaveBeenCalledTimes(1)
    expect(pickForChart).toHaveBeenCalledWith({ exchange: 'NFO', symbol: 'NIFTY02DEC2624550CE' })
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
    // a put the same way
    await cleanup()
    if (services) disposeServices(services)
    ;(pickForChart as jest.Mock).mockClear()
    mockRouter.back.mockClear()
    await open()
    await press('oc-pe-24600')
    expect(pickForChart).toHaveBeenCalledWith({ exchange: 'NFO', symbol: 'NIFTY02DEC2624600PE' })
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
  })

  test("View: Prices shows OI, IV, Change and LTP each side with the reply's IV; View: Greeks shows the reply's Delta, Gamma, Theta and Vega at GREEK_DP", async () => {
    await open()
    // outer to inner on the call's side, inner to outer on the put's
    expect(text('oc-head')).toBe('OIIVChangeLTPStrikeLTPChangeIVOI')
    for (const side of ['ce', 'pe'] as const) {
      const leg = legOf(24550, side)
      const id = `oc-${side}-24550`
      expect([side, text(`${id}-oi`)]).toEqual([side, fmtOi(leg.oi)])
      expect([side, text(`${id}-iv`)]).toEqual([side, fmtPrice(leg.implied_volatility)])
      expect([side, text(`${id}-change`)]).toEqual([side, fmtSigned(leg.ltp - leg.prev_close)])
      expect([side, text(`${id}-ltp`)]).toEqual([side, fmtPrice(leg.ltp)])
    }
    expect(text('oc-strike-24550')).toBe('24,550')
    await focusOn('oc-view')
    expect(hint()).toBe(CHAIN_HINT.view.price('expiries'))
    await press('oc-view')
    expect(text('oc-view')).toBe('View: Greeks')
    expect(text('oc-head')).toBe('VegaThetaGammaDeltaStrikeDeltaGammaThetaVega')
    for (const side of ['ce', 'pe'] as const) {
      const leg = legOf(24550, side)
      const id = `oc-${side}-24550`
      for (const g of ['delta', 'gamma', 'theta', 'vega'] as const) {
        expect([side, g, text(`${id}-${g}`)]).toEqual([side, g, fmtPrice(leg[g], GREEK_DP[g])])
      }
    }
    expect(text('oc-ce-24550-delta')).toMatch(/^0\.\d{4}$/)
    expect(text('oc-pe-24550-delta')).toMatch(/^-0\.\d{4}$/)
    // the view stays as the focus moves, and OK goes back to prices
    expect(hint()).toBe(CHAIN_HINT.view.greeks('expiries'))
    await press('oc-view')
    expect(text('oc-view')).toBe('View: Prices')
  })

  test('moving the focus along the ladder renders no strike row, nor a leg, while the window stays', async () => {
    await open()
    const legCells = jest.spyOn(cells, 'legCells')
    const strikeText = jest.spyOn(cells, 'strikeText')
    // the first focus spends the ATM call's ask: its row alone is told so
    await focusOn('oc-ce-24550')
    expect(strikeText.mock.calls.map(([strike]) => strike)).toEqual([24550])
    strikeText.mockClear()
    legCells.mockClear()
    for (const id of ['oc-pe-24550', 'oc-pe-24500', 'oc-ce-24500', 'oc-ce-24600', 'oc-pe-24650']) {
      await focusOn(id)
    }
    expect(shownRows()).toEqual([7, 8, 9, 10, 11, 12, 13])
    expect(strikeText).not.toHaveBeenCalled()
    expect(legCells).not.toHaveBeenCalled()
    expect(hint()).toBe(CHAIN_HINT.leg)
  })

  test('a spot tick re-renders no StrikeRow; the ladder spot row and ATM follow the next chain read', async () => {
    const legCells = jest.spyOn(cells, 'legCells')
    const strikeText = jest.spyOn(cells, 'strikeText')
    await open()
    expect(legCells).toHaveBeenCalled()
    legCells.mockClear()
    strikeText.mockClear()
    // the underlying ticks: the header's spot follows it, and no strike row renders
    await act(() => {
      sock?.serverSend({
        type: 'market_data',
        symbol: 'NIFTY',
        exchange: 'NSE_INDEX',
        mode: 2,
        data: { ltp: 24612.4 },
      })
    })
    await pass(300)
    expect(text('oc-spot')).toBe(fmtPrice(24612.4))
    expect(legCells).not.toHaveBeenCalled()
    expect(strikeText).not.toHaveBeenCalled()
    // the ladder's spot row and ATM are the chain's until its next read
    expect(text('oc-spot-row')).toContain(fmtPrice(SPOT))
    expect(screen.queryAllByTestId(/^oc-atm-/).map((n) => String(n.props.testID))).toEqual([
      'oc-atm-24550',
    ])
    oa.spot = 24612.4
    await pass(30_000)
    expect(text('oc-spot-row')).toContain(fmtPrice(24612.4))
    expect(screen.queryAllByTestId(/^oc-atm-/).map((n) => String(n.props.testID))).toEqual([
      'oc-atm-24600',
    ])
  })
})

describe('the focus when things change under it (Review Focus 5)', () => {
  test("an expiry pill shows its chain, and the new chain's ATM call has the focus", async () => {
    await open()
    await focusOn('oc-expiry-09DEC26')
    expect(hint()).toBe(CHAIN_HINT.expiry('strikes'))
    const before = screen.getByTestId('oc-ce-24550')
    await press('oc-expiry-09DEC26')
    await answered()
    expect(chainCalls().at(-1)?.body).toMatchObject({ expiry_date: '09DEC26' })
    // the new chain's legs, the ATM call made again to take the focus, the ATM row centred
    expect(legs()).toContain('oc-ce-24550')
    expect(screen.getByTestId('oc-ce-24550')).not.toBe(before)
    expect(preferredIds()).toEqual(['oc-ce-24550'])
    expect(shownRows()).toEqual([7, 8, 9, 10, 11, 12, 13])
    expect(text('oc-ce-24550-ltp')).toBe(
      fmtPrice(legOf(24550, 'ce', { expiry: '09DEC26', bump: 1 }).ltp),
    )
  })

  test('a refresh that shifts the strikes by one keeps the focus on the same leg, still shown', async () => {
    await open()
    // the last row shown: 24650, item 13
    await focusOn('oc-ce-24650')
    expect(rowOf('oc-ce-24650')).toBe(13)
    const el = screen.getByTestId('oc-ce-24650')
    const before = new Set(preferredNow())
    // the spot falls 50: one strike more below, one fewer above
    oa.spot = SPOT - 50
    await pass(30_000)
    expect(rowOf('oc-ce-24650')).toBe(14)
    // the same view, never made again: the focus stays on it
    expect(screen.getByTestId('oc-ce-24650')).toBe(el)
    expect(askedSince(before)).toEqual([])
    expect(shownRows()).toContain(14)
    expect(shownRows()).toEqual([8, 9, 10, 11, 12, 13, 14])
    // and the other way
    oa.spot = SPOT + 50
    await pass(30_000)
    expect(rowOf('oc-ce-24650')).toBe(12)
    expect(screen.getByTestId('oc-ce-24650')).toBe(el)
    expect(shownRows()).toContain(12)
  })

  test("a refresh without the focused strike focuses the nearest strike's same side", async () => {
    await open()
    for (let strike = 24500; strike >= 24050; strike -= 50) await focusOn(`oc-pe-${strike}`)
    expect(shownRows()).toEqual([0, 1, 2, 3, 4, 5, 6])
    // the spot rises 100: 24050 and 24100 are no longer listed
    oa.spot = SPOT + 100
    await pass(30_000)
    expect(legs()).not.toContain('oc-pe-24050')
    expect(preferredIds()).toEqual(['oc-pe-24150'])
    expect(shownRows()).toContain(rowOf('oc-pe-24150'))
    await focusOn('oc-pe-24150')
    expect(hint()).toBe(CHAIN_HINT.leg)
  })

  test('the spot row crossing a strike keeps the focused leg shown', async () => {
    await open()
    await focusOn('oc-pe-24550')
    const el = screen.getByTestId('oc-pe-24550')
    const before = new Set(preferredNow())
    expect(rowOf('oc-pe-24550')).toBe(10)
    // the spot falls below 24550 (still its nearest strike): the spot's row moves above it
    oa.spot = 24540
    await pass(30_000)
    expect(rowOf('oc-spot-row')).toBe(10)
    expect(rowOf('oc-pe-24550')).toBe(11)
    expect(screen.getByTestId('oc-pe-24550')).toBe(el)
    expect(shownRows()).toContain(11)
    // nothing asked for the focus: it stays where the remote left it
    expect(askedSince(before)).toEqual([])
  })

  // The ladder is a focus guide whose destination is the focused leg, so Down from the expiries
  // lands on it. A destination must be a view on the tree: Android finds none for a view that has
  // left it, and the guide, the only candidate for Down, then takes no focus (fix round 1,
  // finding 3).
  test("Down from the expiries reaches the ladder after a refresh drops the focused strike: the destination is the nearest strike's same side, mounted", async () => {
    const guide = watchLadderGuide()
    await open()
    await focusOn('oc-ce-24550')
    expect(guide()?.map(destOf)).toEqual([{ id: 'oc-ce-24550', mounted: true }])
    // up the puts to the lowest strike, the only row Up leaves the ladder from
    for (let strike = 24550; strike >= 24050; strike -= 50) await focusOn(`oc-pe-${strike}`)
    expect(guide()?.map(destOf)).toEqual([{ id: 'oc-pe-24050', mounted: true }])
    await focusOn('oc-expiry-02DEC26')
    expect(hint()).toBe(CHAIN_HINT.expiry('strikes'))
    // the spot rises 100: 24050 and 24100 are no longer listed, and nothing takes the focus
    const before = new Set(preferredNow())
    oa.spot = SPOT + 100
    await pass(30_000)
    expect(legs()).not.toContain('oc-pe-24050')
    expect(askedSince(before)).toEqual([])
    // Down: the nearest strike's put, shown and on the tree
    expect(guide()?.map(destOf)).toEqual([{ id: 'oc-pe-24150', mounted: true }])
    expect(shownRows()).toContain(rowOf('oc-pe-24150'))
  })

  test('Down from the expiries reaches the ladder after its focused leg is made again: the ATM call, then Underlying, the picker and Back', async () => {
    const guide = watchLadderGuide()
    await open()
    await focusOn('oc-ce-24550')
    const first = screen.getByTestId('oc-ce-24550')
    expect(guide()?.map(destOf)).toEqual([{ id: 'oc-ce-24550', mounted: true }])
    await focusOn('oc-underlying')
    await press('oc-underlying')
    expect(screen.getByTestId('oc-picker')).toBeTruthy()
    await pressBack()
    await pass(20)
    expect(screen.queryByTestId('oc-picker')).toBeNull()
    // Underlying asked for the focus, so the ATM call (asked for it first) was made again
    expect(screen.getByTestId('oc-ce-24550')).not.toBe(first)
    expect(guide()?.map(destOf)).toEqual([{ id: 'oc-ce-24550', mounted: true }])
  })

  test("a refresh that lists no put at the focused strike leaves the ladder no destination (Android's nearest leg) until the put is listed again", async () => {
    const guide = watchLadderGuide()
    await open()
    await focusOn('oc-pe-24600')
    await focusOn('oc-expiry-02DEC26')
    expect(guide()?.map(destOf)).toEqual([{ id: 'oc-pe-24600', mounted: true }])
    oa.noLeg = new Set(['24600:pe'])
    await pass(30_000)
    expect(legs()).not.toContain('oc-pe-24600')
    expect(legs()).toContain('oc-ce-24600')
    // an empty list, which clears Android's; never undefined, which would keep the view that left
    expect(guide()).toEqual([])
    oa.noLeg = new Set()
    await pass(30_000)
    expect(guide()?.map(destOf)).toEqual([{ id: 'oc-pe-24600', mounted: true }])
  })
})

describe('problems and loading (design 5.0 item 7)', () => {
  test("no expiries: 'No option expiries for RELIANCE.' with Change underlying focused, and OK on it opens the picker", async () => {
    oa.expiries.RELIANCE = []
    await open({ params: { exchange: 'NSE', symbol: 'RELIANCE' } })
    expect(text('oc-underlying')).toBe('Underlying: RELIANCE')
    expect(text('oc-error')).toBe('No option expiries for RELIANCE.')
    expect(text('oc-change-underlying')).toBe(CHAIN_COPY.changeUnderlying)
    expect(preferredIds()).toEqual(['oc-change-underlying'])
    expect(chainCalls()).toHaveLength(0)
    await focusOn('oc-change-underlying')
    expect(hint()).toBe(CHAIN_HINT.changeUnderlying)
    await press('oc-change-underlying')
    expect(screen.getByTestId('oc-picker')).toBeTruthy()
    expect(preferred('oc-picker-field')).toBe(true)
  })

  test("a failed read: its sentence with Try again focused; a failed refresh keeps the rows and the footer says 'Couldn't refresh at 10:42:13. Retrying.'", async () => {
    oa.chain = 'fail'
    const lines = expectLog('info', /\[optionchain\] chain (read|refresh) failed: Server$/)
    const recovered = expectLog('info', /\[optionchain\] chain refresh recovered$/)
    await open()
    const down = new ApiError({ kind: 'Server', status: 500, endpoint: 'optionchain' })
    expect(text('oc-error')).toBe(userMessage(down))
    expect(text('oc-retry')).toBe('Try again')
    expect(preferredIds()).toEqual(['oc-retry'])
    expect(legs()).toEqual([])
    await focusOn('oc-retry')
    expect(hint()).toBe(CHAIN_HINT.retry)
    // Try again reads it again; the ATM call then has the focus
    oa.chain = 'ok'
    await press('oc-retry')
    await answered()
    expect(screen.queryByTestId('oc-error')).toBeNull()
    expect(preferredIds()).toEqual(['oc-ce-24550'])
    await cleanup()
    if (services) disposeServices(services)

    // a refresh that fails at 10:42:13: the rows stay, and the footer says so. Opened at
    // 10:41:42, the poll's first read, 30 s after the chain's, answers within the next second
    // (the read lane's bucket, shared with the calendars), at 10:42:13.
    oa.chain = 'ok'
    await open({ at: NOW - 31_000 })
    expect(text('oc-footer')).toMatch(/· Updated 10:41:42$/)
    const rows = legs()
    oa.chain = 'fail'
    await pass(30_000)
    expect(legs()).toEqual(rows)
    expect(text('oc-footer')).toBe("Couldn't refresh at 10:42:13. Retrying.")
    expect(lines).toHaveLength(2)
    // the next good read says when it was read
    oa.chain = 'ok'
    await pass(30_000)
    expect(text('oc-footer')).toMatch(/· Updated 10:42:43$/)
    expect(screen.queryByTestId('oc-error')).toBeNull()
    expect(recovered).toHaveLength(1)
  })

  test('a failed expiry read: its sentence with Try again, which reads the expiries again', async () => {
    oa.expiries.NIFTY = 'fail'
    expectLog('info', /\[optionchain\] expiries read failed: Server$/)
    await open()
    expect(text('oc-error')).toBe(
      userMessage(new ApiError({ kind: 'Server', status: 500, endpoint: 'expiry' })),
    )
    expect(preferredIds()).toEqual(['oc-retry'])
    oa.expiries.NIFTY = EXPIRIES
    await press('oc-retry')
    await answered()
    expect(expiryCalls()).toHaveLength(2)
    expect(preferredIds()).toEqual(['oc-ce-24550'])
  })

  test("while the first reads are out, the header, the expiry row and empty ladder rows show (the screen's layout, no spinner)", async () => {
    oa.expiries.NIFTY = 'hold'
    await open()
    expect(text('oc-underlying')).toBe('Underlying: NIFTY')
    expect(text('oc-view')).toBe('View: Prices')
    expect(text('oc-spot')).toBe('--')
    expect(screen.queryAllByTestId(/^oc-expiry-frame-\d+$/).length).toBeGreaterThan(0)
    expect(screen.queryAllByTestId(/^oc-frame-\d+$/)).toHaveLength(TV_FIT.rows)
    expect(text('oc-head')).toBe('OIIVChangeLTPStrikeLTPChangeIVOI')
    expect(
      screen.getByTestId('oc-screen').queryAll((n) => String(n.type).includes('ActivityIndicator')),
    ).toEqual([])
    expect(text('oc-footer')).toBe('')
    // the first focus is Underlying, and its hint says so
    expect(preferredIds()).toEqual(['oc-underlying'])
    await focusOn('oc-underlying')
    expect(hint()).toBe(CHAIN_HINT.underlying(null))
    // the reads land: the frames give way to the chain, and the ATM call takes the focus
    oa.held[0]?.()
    await answered()
    expect(screen.queryAllByTestId(/^oc-frame-\d+$/)).toHaveLength(0)
    expect(preferredIds()).toEqual(['oc-ce-24550'])
  })

  test('the option chain keep-awake tag is active while the chain shows, and released while the first read has failed', async () => {
    expect(OPTION_CHAIN_KEEP_AWAKE_TAG).toBe('openalgo-tv-option-chain')
    await open()
    expect(mockAwake.on.has(OPTION_CHAIN_KEEP_AWAKE_TAG)).toBe(true)
    // not in front: released
    await act(async () => {
      mockFocus.on = false
      for (const fn of Array.from(mockFocus.subs)) fn()
    })
    await pass(20)
    expect(mockAwake.on.has(OPTION_CHAIN_KEEP_AWAKE_TAG)).toBe(false)
    await cleanup()
    if (services) disposeServices(services)
    mockFocus.on = true

    oa.chain = 'fail'
    expectLog('info', /\[optionchain\] chain read failed: Server$/)
    await open()
    expect(screen.getByTestId('oc-retry')).toBeTruthy()
    expect(mockAwake.on.has(OPTION_CHAIN_KEEP_AWAKE_TAG)).toBe(false)
    oa.chain = 'ok'
    await press('oc-retry')
    await answered()
    expect(mockAwake.on.has(OPTION_CHAIN_KEEP_AWAKE_TAG)).toBe(true)
  })
})

describe('the underlying picker', () => {
  const pickerIds = () =>
    screen
      .queryAllByTestId(/^oc-picker-row-\d+$/)
      .map((n) => Number(String(n.props.testID).replace('oc-picker-row-', '')))
  /** The picker's rows as they read, walking the focus down until no new row mounts. */
  async function pickerRows(): Promise<string[]> {
    const seen = new Map<number, string>()
    const collect = () => {
      for (const i of pickerIds()) seen.set(i, text(`oc-picker-row-${i}`))
    }
    collect()
    for (let last = -1; ; ) {
      const ids = pickerIds()
      if (ids.length === 0) break
      const max = Math.max(...ids)
      if (max === last) break
      last = max
      await focusOn(`oc-picker-row-${max}`)
      collect()
    }
    return [...seen.entries()].sort((x, y) => x[0] - y[0]).map(([, t]) => t)
  }
  /** The item index of the picker's list row holding `id`. */
  const itemOf = (id: string): number => rowIn(id, /^oc-picker-list-row-(\d+)$/)
  const pickerShown = (item: number) => {
    const clip = flat('oc-picker-list')
    const top = flat(`oc-picker-list-row-${item}`).top as number
    return top >= 0 && top < (clip.height as number)
  }
  const typeIn = async (words: string) => {
    await fireEvent.changeText(screen.getByTestId('oc-picker-field-input'), words)
    await pass(20)
  }

  test("the picker lists the field, then NIFTY, BANKNIFTY, FINNIFTY, MIDCPNIFTY, NIFTYNXT50, SENSEX, BANKEX, SENSEX50, then the shown list's underlyings; typing RELI lists NSE:RELIANCE, whose chain opens on NFO; Back closes the picker and Underlying has the focus", async () => {
    oa.search.RELI = [
      searchRow('RELIANCE', 'NSE'),
      searchRow('RELIANCE', 'BSE'),
      searchRow('RELIANCE30DEC26FUT', 'NFO'),
    ]
    await open()
    await focusOn('oc-underlying')
    await press('oc-underlying')
    expect(screen.getByTestId('oc-picker')).toBeTruthy()
    // a focus guide that keeps the focus in it while it is open
    expect(screen.getByTestId('oc-picker').props).toMatchObject({
      trapFocusUp: true,
      trapFocusDown: true,
      trapFocusLeft: true,
      trapFocusRight: true,
    })
    // the field first, with the focus
    expect(preferred('oc-picker-field')).toBe(true)
    await focusOn('oc-picker-field')
    expect(hint()).toBe(CHAIN_HINT.pickerField)
    expect(text('oc-picker-heading-indices')).toBe(CHAIN_COPY.indices)
    await focusOn('oc-picker-row-1')
    expect(hint()).toBe(CHAIN_HINT.picker)
    expect(await pickerRows()).toEqual([
      'NIFTY · NFO',
      'BANKNIFTY · NFO',
      'FINNIFTY · NFO',
      'MIDCPNIFTY · NFO',
      'NIFTYNXT50 · NFO',
      'SENSEX · BFO',
      'BANKEX · BFO',
      'SENSEX50 · BFO',
      // the shown list's: each underlying once, none listed above it, none without options
      'HDFCBANK · NFO',
      'CRUDEOIL · MCX',
    ])
    expect(text('oc-picker-heading-watchlist')).toBe(CHAIN_COPY.fromWatchlist)
    // typing searches as the symbol search does
    await focusOn('oc-picker-field')
    await typeIn('RELI')
    await pass(400)
    await answered()
    expect(calls.filter((c) => c.url.endsWith('/api/v1/search')).map((c) => c.body)).toEqual([
      { query: 'RELI' },
    ])
    expect(await pickerRows()).toEqual(['RELIANCE · NFO'])
    expect(screen.queryByTestId('oc-picker-heading-indices')).toBeNull()
    await press('oc-picker-row-0')
    await answered()
    // the picker closes, RELIANCE's chain opens on NFO, and its ATM call takes the focus
    expect(screen.queryByTestId('oc-picker')).toBeNull()
    expect(text('oc-underlying')).toBe('Underlying: RELIANCE')
    expect(expiryCalls().at(-1)?.body).toEqual({
      symbol: 'RELIANCE',
      exchange: 'NFO',
      instrumenttype: 'options',
    })
    expect(chainCalls().at(-1)?.body).toMatchObject({ underlying: 'RELIANCE', exchange: 'NFO' })
    expect(preferredIds()).toEqual(['oc-ce-24550'])
    // the picker again, then Back: closed, and Underlying has the focus
    const underlying = screen.getByTestId('oc-underlying')
    await press('oc-underlying')
    expect(screen.getByTestId('oc-picker')).toBeTruthy()
    await pressBack()
    await pass(20)
    expect(screen.queryByTestId('oc-picker')).toBeNull()
    expect(screen.getByTestId('oc-underlying')).not.toBe(underlying)
    expect(preferredIds()).toEqual(['oc-underlying'])
    // Back went one step only: the screen is still here
    expect(mockRouter.back).not.toHaveBeenCalled()
  })

  test('a picker built from a 250-item list mounts at most 50 rows, and moving down 20 rows keeps the focused row shown', async () => {
    const many = Array.from({ length: 250 }, (_, i) => at('NSE', `S${String(i).padStart(3, '0')}`))
    await open({ view: web([list('big', 'All', many)]), shown: 'big' })
    await press('oc-underlying')
    // the list is windowed: never more rows mounted than shown and one either side
    for (let i = 0; i <= 20; i++) {
      await focusOn(`oc-picker-row-${i}`)
      expect([i, pickerShown(itemOf(`oc-picker-row-${i}`))]).toEqual([i, true])
      expect(pickerIds().length).toBeLessThanOrEqual(12)
      if (i === 8) expect(text('oc-picker-row-8')).toBe('S000 · NFO')
    }
    // on to the end: the eight indices and the list's first 42, 50 rows
    await pickerRows()
    expect(Math.max(...pickerIds())).toBe(49)
    expect(text('oc-picker-row-49')).toBe('S041 · NFO')
    expect(screen.queryByTestId('oc-picker-row-50')).toBeNull()
  })

  test("the picker's search finds nothing: 'No underlyings match XYZ'; it fails: its sentence with Retry, and Retry searches again", async () => {
    oa.search.XYZ = []
    oa.search.BAD = 'fail'
    await open()
    await press('oc-underlying')
    await typeIn('XYZ')
    await pass(400)
    await answered()
    expect(text('oc-picker-line')).toBe('No underlyings match XYZ')
    expect(screen.queryAllByTestId(/^oc-picker-row-\d+$/)).toEqual([])
    await typeIn('BAD')
    await pass(400)
    await answered()
    expect(text('oc-picker-line')).toBe(
      userMessage(new ApiError({ kind: 'Server', status: 500, endpoint: 'search' })),
    )
    expect(text('oc-picker-retry')).toBe(CHAIN_COPY.pickerRetry)
    await focusOn('oc-picker-retry')
    expect(hint()).toBe(CHAIN_HINT.pickerRetry)
    oa.search.BAD = [searchRow('BAD', 'NSE')]
    const before = calls.filter((c) => c.url.endsWith('/api/v1/search')).length
    await press('oc-picker-retry')
    await answered()
    expect(calls.filter((c) => c.url.endsWith('/api/v1/search'))).toHaveLength(before + 1)
    expect(screen.queryByTestId('oc-picker-retry')).toBeNull()
    expect(await pickerRows()).toEqual(['BAD · NFO'])
  })

  // The picker holds the focus while it is open: a chain that lands behind it asks no leg for the
  // focus. On the TV a leg made preferred takes it at once (a direct request, which the picker's
  // trap does not stop), so OK would open that leg's chart (fix round 1, finding 1).
  test('the picker opened while the first reads are out keeps the focus when the chain lands behind it; Back then gives it to Underlying', async () => {
    oa.expiries.NIFTY = 'hold'
    await open()
    expect(preferredIds()).toEqual(['oc-underlying'])
    await focusOn('oc-underlying')
    await press('oc-underlying')
    await focusOn('oc-picker-field')
    expect(hint()).toBe(CHAIN_HINT.pickerField)
    // the expiries, then the chain, land behind the picker
    oa.held[0]?.()
    await answered()
    expect(screen.queryAllByTestId(/^oc-frame-\d+$/)).toHaveLength(0)
    expect(legs()).toContain('oc-ce-24550')
    expect(screen.getByTestId('oc-picker')).toBeTruthy()
    expect(legsPreferred()).toEqual([])
    expect(hint()).toBe(CHAIN_HINT.pickerField)
    // Back closes the picker: Underlying has the focus, and no leg asks for it
    await pressBack()
    await pass(20)
    expect(screen.queryByTestId('oc-picker')).toBeNull()
    expect(preferredIds()).toEqual(['oc-underlying'])
    expect(mockRouter.back).not.toHaveBeenCalled()
  })

  test('the picker opened from Change underlying keeps the focus when the empty list, read again, now lists expiries and the chain lands', async () => {
    oa.expiries.RELIANCE = []
    await open({ params: { exchange: 'NSE', symbol: 'RELIANCE' } })
    await focusOn('oc-change-underlying')
    await press('oc-change-underlying')
    await focusOn('oc-picker-field')
    expect(hint()).toBe(CHAIN_HINT.pickerField)
    // the server lists RELIANCE's expiries again: the read 30 s on finds them, and its chain lands
    oa.expiries.RELIANCE = EXPIRIES
    await pass(30_000)
    await answered()
    expect(chainCalls().at(-1)?.body).toMatchObject({ underlying: 'RELIANCE' })
    expect(legs()).toContain('oc-ce-24550')
    expect(screen.getByTestId('oc-picker')).toBeTruthy()
    expect(legsPreferred()).toEqual([])
    expect(hint()).toBe(CHAIN_HINT.pickerField)
  })

  test('picking the underlying already shown reads its chain again (Try again), and closes the picker', async () => {
    await open()
    const expiries = expiryCalls().length
    const chains = chainCalls().length
    await press('oc-underlying')
    await press('oc-picker-row-0')
    await answered()
    expect(screen.queryByTestId('oc-picker')).toBeNull()
    expect(text('oc-underlying')).toBe('Underlying: NIFTY')
    expect(expiryCalls()).toHaveLength(expiries + 1)
    expect(chainCalls()).toHaveLength(chains + 1)
  })
})

describe('the remote', () => {
  test('hints: a leg, an expiry, Underlying, View in Prices and in Greeks, the picker field and rows, Try again and Change underlying, as CHAIN_HINT words them', async () => {
    expect(CHAIN_HINT.leg).toBe(
      'OK: open chart · Up/Down: strikes · Left/Right: call or put · Back: return to chart',
    )
    // the header's and an expiry's Down: what it reaches, else no Down at all (task 8b)
    expect(CHAIN_HINT.expiry('strikes')).toBe(
      'OK: show this expiry · Left/Right: move · Down: strikes · Back: return to chart',
    )
    expect(CHAIN_HINT.expiry('retry')).toBe(
      'OK: show this expiry · Left/Right: move · Down: try again · Back: return to chart',
    )
    expect(CHAIN_HINT.expiry(null)).toBe(
      'OK: show this expiry · Left/Right: move · Back: return to chart',
    )
    expect(CHAIN_HINT.underlying('expiries')).toBe(
      'OK: change underlying · Left/Right: move · Down: expiries · Back: return to chart',
    )
    expect(CHAIN_HINT.underlying('retry')).toBe(
      'OK: change underlying · Left/Right: move · Down: try again · Back: return to chart',
    )
    expect(CHAIN_HINT.underlying('change')).toBe(
      'OK: change underlying · Left/Right: move · Down: change underlying · Back: return to chart',
    )
    expect(CHAIN_HINT.underlying(null)).toBe(
      'OK: change underlying · Left/Right: move · Back: return to chart',
    )
    expect(CHAIN_HINT.view.price('expiries')).toBe(
      'OK: show Greeks · Left/Right: move · Down: expiries · Back: return to chart',
    )
    expect(CHAIN_HINT.view.greeks('expiries')).toBe(
      'OK: show prices · Left/Right: move · Down: expiries · Back: return to chart',
    )
    expect(CHAIN_HINT.view.price(null)).toBe(
      'OK: show Greeks · Left/Right: move · Back: return to chart',
    )
    expect({
      pickerField: CHAIN_HINT.pickerField,
      pickerFieldEmpty: CHAIN_HINT.pickerFieldEmpty,
      picker: CHAIN_HINT.picker,
      pickerRetry: CHAIN_HINT.pickerRetry,
      retry: CHAIN_HINT.retry,
      changeUnderlying: CHAIN_HINT.changeUnderlying,
    }).toEqual({
      pickerField: 'OK: type · Down: underlyings · Back: close',
      pickerFieldEmpty: 'OK: type · Back: close',
      picker: 'OK: show its option chain · Back: close',
      pickerRetry: 'OK: try again · Back: close',
      retry: 'OK: try again · Back: return to chart',
      changeUnderlying: 'OK: change underlying · Back: return to chart',
    })
    await open()
    const cases: [string, string][] = [
      ['oc-ce-24550', CHAIN_HINT.leg],
      ['oc-pe-24600', CHAIN_HINT.leg],
      ['oc-expiry-30DEC26', CHAIN_HINT.expiry('strikes')],
      ['oc-underlying', CHAIN_HINT.underlying('expiries')],
      ['oc-view', CHAIN_HINT.view.price('expiries')],
    ]
    for (const [id, words] of cases) {
      await focusOn(id)
      expect([id, hint()]).toEqual([id, words])
    }
    await press('oc-view')
    expect(hint()).toBe(CHAIN_HINT.view.greeks('expiries'))
    await focusOn('oc-underlying')
    await press('oc-underlying')
    await focusOn('oc-picker-field')
    expect(hint()).toBe(CHAIN_HINT.pickerField)
    await focusOn('oc-picker-row-0')
    expect(hint()).toBe(CHAIN_HINT.picker)
    // nothing found: Down reaches nothing, and the field's hint says no more than is true
    oa.search.QQQ = []
    await focusOn('oc-picker-field')
    await fireEvent.changeText(screen.getByTestId('oc-picker-field-input'), 'QQQ')
    await pass(400)
    await answered()
    expect(hint()).toBe(CHAIN_HINT.pickerFieldEmpty)
    // the TV keyboard up: Down moves among its keys, and Back hides it, then closes the picker
    // (final review (g); task 9a fix round 1)
    await fireEvent(screen.getByTestId('oc-picker-field-input'), 'focus')
    expect(hint()).toBe(CHAIN_HINT.pickerTyping)
    expect(CHAIN_HINT.pickerTyping).toBe('Done: search · Back: hide the keyboard then close')
    await fireEvent(screen.getByTestId('oc-picker-field-input'), 'blur')
    expect(hint()).toBe(CHAIN_HINT.pickerFieldEmpty)
    // every hint is words: no glyphs or emojis (design 5.0)
    const downs = ['expiries', 'strikes', 'retry', 'change', null] as const
    const every = Object.values(CHAIN_HINT).flatMap((h) =>
      typeof h === 'string'
        ? [h]
        : typeof h === 'function'
          ? downs.map((d) => h(d))
          : Object.values(h).flatMap((f) => downs.map((d) => f(d))),
    )
    expect(every.length).toBeGreaterThan(20)
    for (const words of every) expect(words).toMatch(/^[A-Za-z :/·.]+$/)
  })

  // Back hides the TV keyboard and leaves the focus in the picker's field (no blur on Android): the
  // box's hint again once the app hears the keyboard go, or, where keyboardDidHide never comes, the
  // next D-pad key or OK that reaches the app; OK there raises the keyboard again (task 9a).
  test("Back that closes the TV keyboard gives the picker's field its box's hint again, though it keeps the focus: from keyboardDidHide, or from the next key", async () => {
    const keyboard = fakeKeyboard()
    await open()
    await focusOn('oc-underlying')
    await press('oc-underlying')
    await focusOn('oc-picker-field')
    expect(hint()).toBe(CHAIN_HINT.pickerField)
    // OK in the box: the focus goes to its TextInput, and the keyboard comes up
    await remote('select')
    await press('oc-picker-field')
    await fireEvent(screen.getByTestId('oc-picker-field'), 'blur')
    await focusOn('oc-picker-field-input')
    expect(hint()).toBe(CHAIN_HINT.pickerTyping)
    // Back: the keyboard goes, the focus stays in the field
    await act(async () => keyboard.emit('keyboardDidHide'))
    expect(hint()).toBe(CHAIN_HINT.pickerField)
    // OK on the field raises it again
    await remote('select')
    expect(hint()).toBe(CHAIN_HINT.pickerTyping)
    // Back, and no keyboardDidHide: Down reaches the app, so the keyboard is down
    await remote('down')
    expect(hint()).toBe(CHAIN_HINT.pickerField)
    // OK again, then Down into the underlyings: the blur says it too
    await remote('select')
    expect(hint()).toBe(CHAIN_HINT.pickerTyping)
    await fireEvent(screen.getByTestId('oc-picker-field-input'), 'blur')
    await pass(20)
    expect(hint()).toBe(CHAIN_HINT.pickerField)
  })

  // The owner's TV (task 9a's device facts, build 08ffe70): Gboard for TV floats over the app, so
  // keyboardDidShow and keyboardDidHide never come, and the keyboard takes the first Back. Until
  // the next D-pad key or OK the typing hint stays up, so it names both of Back's steps: true with
  // the keyboard up and after Back has hidden it (task 9a fix round 1).
  test('with no keyboardDidHide (the owner\'s TV), the hint after the Back that hid the keyboard is still true: "Done: search · Back: hide the keyboard then close", and the next Back closes the picker', async () => {
    fakeKeyboard()
    await open()
    await focusOn('oc-underlying')
    await press('oc-underlying')
    await focusOn('oc-picker-field')
    await remote('select')
    await press('oc-picker-field')
    await fireEvent(screen.getByTestId('oc-picker-field'), 'blur')
    await focusOn('oc-picker-field-input')
    expect(hint()).toBe(CHAIN_HINT.pickerTyping)
    // Back: the keyboard takes it and hides; the app hears nothing, and the field keeps the focus
    await pass(20)
    expect(hint()).toBe('Done: search · Back: hide the keyboard then close')
    // the next Back reaches the app and closes the picker, as the hint said
    expect(screen.getByTestId('oc-picker')).toBeTruthy()
    await pressBack()
    await pass(20)
    expect(screen.queryByTestId('oc-picker')).toBeNull()
    // the hint line is one line on the 864 dp content box, at its caption size
    expect(textWidthAtMost(CHAIN_HINT.pickerTyping, size.caption)).toBeLessThanOrEqual(
      CONTENT.width,
    )
  })

  // Design 5.0 item 2: a hint says only what is true. Down from the header reaches the expiries
  // only while their pills show, and Down from an expiry the strikes only while the ladder shows;
  // otherwise it names the problem's one button below, or says nothing of Down (task 8b).
  describe("Down in the header's and an expiry's hints is true in every state", () => {
    test('while the expiries are read: Underlying and View say nothing of Down; once they show, Down: expiries', async () => {
      oa.expiries.NIFTY = 'hold'
      await open()
      await focusOn('oc-underlying')
      expect(hint()).toBe(CHAIN_HINT.underlying(null))
      await focusOn('oc-view')
      expect(hint()).toBe(CHAIN_HINT.view.price(null))
      // the expiries land with the focus still on View: its hint follows
      oa.chain = 'hold'
      oa.held[0]?.()
      await answered()
      expect(screen.queryAllByTestId(/^oc-expiry-\d\d[A-Z]{3}\d\d$/).length).toBe(3)
      expect(hint()).toBe(CHAIN_HINT.view.price('expiries'))
      await focusOn('oc-underlying')
      expect(hint()).toBe(CHAIN_HINT.underlying('expiries'))
    })

    test("a failed expiry read: Underlying's Down names Try again; no expiries: it names Change underlying", async () => {
      oa.expiries.NIFTY = 'fail'
      expectLog('info', /\[optionchain\] expiries read failed: Server$/)
      await open()
      expect(screen.getByTestId('oc-retry')).toBeTruthy()
      await focusOn('oc-underlying')
      expect(hint()).toBe(CHAIN_HINT.underlying('retry'))
      await focusOn('oc-view')
      expect(hint()).toBe(CHAIN_HINT.view.price('retry'))
      await cleanup()
      if (services) disposeServices(services)

      oa.expiries.RELIANCE = []
      await open({ params: { exchange: 'NSE', symbol: 'RELIANCE' } })
      expect(screen.getByTestId('oc-change-underlying')).toBeTruthy()
      await focusOn('oc-underlying')
      expect(hint()).toBe(CHAIN_HINT.underlying('change'))
    })

    test("an expiry while its chain is read says nothing of Down; then Down: strikes; a failed read or no strikes: Down names Try again; Underlying's stays Down: expiries", async () => {
      oa.chain = 'hold'
      await open()
      await focusOn('oc-expiry-02DEC26')
      expect(screen.queryAllByTestId(/^oc-frame-\d+$/)).toHaveLength(TV_FIT.rows)
      expect(hint()).toBe(CHAIN_HINT.expiry(null))
      await focusOn('oc-underlying')
      expect(hint()).toBe(CHAIN_HINT.underlying('expiries'))
      await focusOn('oc-expiry-02DEC26')
      // the chain lands while the focus stays on the pill: its hint follows
      oa.chain = 'ok'
      for (const release of oa.chainHeld.splice(0)) release()
      await answered()
      expect(legs().length).toBeGreaterThan(0)
      expect(hint()).toBe(CHAIN_HINT.expiry('strikes'))
      // another expiry whose read fails: Try again is what Down reaches
      oa.chain = 'fail'
      expectLog('info', /\[optionchain\] chain read failed: Server$/)
      await focusOn('oc-expiry-09DEC26')
      await press('oc-expiry-09DEC26')
      await answered()
      expect(screen.getByTestId('oc-retry')).toBeTruthy()
      await focusOn('oc-expiry-09DEC26')
      expect(hint()).toBe(CHAIN_HINT.expiry('retry'))
      await focusOn('oc-underlying')
      expect(hint()).toBe(CHAIN_HINT.underlying('expiries'))
      // an expiry with no strikes: its Try again too
      oa.chain = 'empty'
      await focusOn('oc-expiry-30DEC26')
      await press('oc-expiry-30DEC26')
      await answered()
      expect(text('oc-error')).toBe('No strikes for NIFTY 30 Dec.')
      await focusOn('oc-expiry-30DEC26')
      expect(hint()).toBe(CHAIN_HINT.expiry('retry'))
    })
  })

  // Android's focus search leaves a view by the whole screen unless a trap keeps it in: Left from a
  // call (20..384 dp) finds Underlying (10..~240 dp, in the header), Right from a put (480..844 dp)
  // finds View (to 854 dp), and no other leg lies that way. The ladder traps Left and Right so the
  // leg hint's 'Left/Right: call or put' is true; Up and Down still leave it for the expiries. Jest
  // lays nothing out, so the trap is what a case can see (fix round 1, finding 2).
  // Right on the last expiry found the header's View when the chips end left of it (final review).
  test('Left and Right at the end of the expiries stay on the expiry row; Up and Down leave it', async () => {
    await open()
    const row = screen.getByTestId('oc-expiries')
    // the props one by one: a destination is a view too big to print
    const { trapFocusLeft, trapFocusRight, trapFocusUp, trapFocusDown } = row.props
    expect([trapFocusLeft, trapFocusRight]).toEqual([true, true])
    expect([trapFocusUp, trapFocusDown]).toEqual([undefined, undefined])
  })

  test('Left on a call and Right on a put stay on the ladder (the leg hint is true); Up and Down leave it', async () => {
    await open()
    const ladder = screen.getByTestId('oc-ladder-guide')
    expect(ladder.props).toMatchObject({ trapFocusLeft: true, trapFocusRight: true })
    expect(ladder.props.trapFocusUp).toBeFalsy()
    expect(ladder.props.trapFocusDown).toBeFalsy()
    // every leg is inside it
    const inGuide = (id: string) => {
      for (let n: El | null = screen.getByTestId(id).parent; n !== null; n = n.parent) {
        if (n === ladder) return true
      }
      return false
    }
    expect(legs().filter((id) => !inGuide(id))).toEqual([])
    expect(legs().length).toBeGreaterThan(0)
    await focusOn('oc-ce-24550')
    expect(hint()).toBe(CHAIN_HINT.leg)
  })

  test('Back with no picker open: router.back() and no pick', async () => {
    await open()
    await focusOn('oc-ce-24550')
    await pressBack()
    await pass(20)
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
    expect(pickForChart).not.toHaveBeenCalled()
    // a second Back while it goes is the screen's: it goes once
    await pressBack()
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
    // with nothing beneath (a cold start onto the link), the chart's route replaces it
    await cleanup()
    if (services) disposeServices(services)
    mockRouter.back.mockClear()
    mockRouter.canGoBack.mockImplementation(() => false)
    await open()
    await pressBack()
    expect(mockRouter.back).not.toHaveBeenCalled()
    expect(mockRouter.replace).toHaveBeenCalledWith('/')
  })

  test('no focusable element names Buy, Sell or an order, and there is no ticket', async () => {
    await open()
    await press('oc-underlying')
    const focusables = screen
      .queryAllByTestId(/./)
      .filter((n) => typeof n.props.onPress === 'function' || n.props.focusable === true)
    expect(focusables.length).toBeGreaterThan(20)
    for (const n of focusables) {
      expect([n.props.testID, textOf(n)]).toEqual([
        n.props.testID,
        expect.not.stringMatching(/\b(buy|sell|order|ticket)\b/i),
      ])
    }
    expect(screen.queryAllByTestId(/ticket|order|buy|sell/i)).toEqual([])
    // every word on screen
    expect(textOf(screen.getByTestId('oc-screen'))).not.toMatch(/\b(buy|sell|order|ticket)\b/i)
  })
})

/**
 * Every destinations array each focus guide is handed, by testID, as handed: on a TV each new array
 * is a native setDestinations, so a case counts the distinct arrays (spied as watchLadderGuide is).
 */
function watchGuides(): (testID: string) => readonly unknown[][] {
  const rn = require('react-native') as typeof import('react-native')
  const Guide = rn.TVFocusGuideView
  const handed = new Map<string, unknown[][]>()
  const spy = (p: ComponentProps<typeof Guide>) => {
    const id = String(p.testID)
    if (p.destinations !== undefined) handed.set(id, [...(handed.get(id) ?? []), p.destinations])
    return <Guide {...p} />
  }
  type Getter = { TVFocusGuideView: { component: typeof spy } }
  jest
    .spyOn(rn as unknown as Getter, 'TVFocusGuideView', 'get')
    .mockReturnValue(spy as unknown as Getter['TVFocusGuideView'])
  return (testID) => handed.get(testID) ?? []
}

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * (r as number) + 0.7152 * (g as number) + 0.0722 * (b as number)
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

describe("the option chain's finishing fixes (task 8b)", () => {
  // A live tick reaches only the half that holds its quote: the screen, the strike rows and the
  // other halves render nothing. The anchored half's view must stay on the tree through a tick
  // (its ref is not set again), or the screen would hear it leave and arrive and render (fix 1).
  test('ten live ticks on the focused leg render its half alone: the screen and every strike row render no time', async () => {
    await open()
    await focusOn('oc-ce-24550')
    const leg = legOf(24550, 'ce')
    const screenRenders = jest.spyOn(chainHook, 'useOptionChain')
    const strikeText = jest.spyOn(cells, 'strikeText')
    const legCells = jest.spyOn(cells, 'legCells')
    for (let i = 1; i <= 10; i++) {
      await act(() => {
        sock?.serverSend({
          type: 'market_data',
          symbol: leg.symbol,
          exchange: 'NFO',
          mode: 1,
          data: { ltp: 200 + i },
        })
      })
      await pass(300)
    }
    expect(text('oc-ce-24550-ltp')).toBe('210.00')
    expect(screenRenders).toHaveBeenCalledTimes(0)
    expect(strikeText).toHaveBeenCalledTimes(0)
    // the ticked half alone, once a tick
    expect(legCells.mock.calls.map(([l]) => l.symbol)).toEqual(Array(10).fill(leg.symbol))
  })

  // One ticker for the screen, as the watchlist has (tasks 3a-3c's carry): the legs and the header's
  // spot are told of their ticks together, one commit per 250 ms window, not each on its own
  // trailing timer (final review).
  test('legs ticking at their own moments render together, at most once per 250 ms window', async () => {
    await open()
    await pass(1_000)
    const real = cells.legCells
    const times: number[] = []
    jest.spyOn(cells, 'legCells').mockImplementation((l, v) => {
      times.push(Date.now())
      return real(l, v)
    })
    const ticked = [24500, 24550, 24600].flatMap((k) => [legOf(k, 'ce'), legOf(k, 'pe')])
    for (let step = 0; step < 10; step++) {
      for (const [i, leg] of ticked.entries()) {
        await act(() => {
          sock?.serverSend({
            type: 'market_data',
            symbol: leg.symbol,
            exchange: 'NFO',
            mode: 1,
            data: { ltp: 300 + step + i / 100 },
          })
        })
        await pass(7)
      }
    }
    await pass(300)
    const windows = [...new Set(times)].sort((a, b) => a - b)
    expect(windows.length).toBeGreaterThan(1)
    for (let i = 1; i < windows.length; i++) {
      expect((windows[i] ?? 0) - (windows[i - 1] ?? 0)).toBeGreaterThanOrEqual(250)
    }
    expect(text('oc-pe-24600-ltp')).toBe('309.05')
  })

  // In the Greeks view a tick changes the LTP, which no cell shows: the half's cells render no time
  // (final review (m)); back in the prices view the ticked LTP shows.
  test("Greeks view: ten live ticks on a leg render none of its Greek cells; the prices view then shows the tick's LTP", async () => {
    await open()
    await focusOn('oc-view')
    await press('oc-view')
    const leg = legOf(24550, 'ce')
    const legCells = jest.spyOn(cells, 'legCells')
    const before = text('oc-ce-24550-delta')
    for (let i = 1; i <= 10; i++) {
      await act(() => {
        sock?.serverSend({
          type: 'market_data',
          symbol: leg.symbol,
          exchange: 'NFO',
          mode: 1,
          data: { ltp: 200 + i },
        })
      })
      await pass(300)
    }
    expect(legCells).toHaveBeenCalledTimes(0)
    expect(text('oc-ce-24550-delta')).toBe(before)
    await press('oc-view')
    expect(text('oc-ce-24550-ltp')).toBe('210.00')
  })

  // Each new destinations array is a native setDestinations: a guide is handed a new one only when
  // its view changes, never on a move or a render that leaves it (fix 2).
  test("the guides' destinations are one array while their view stays: moves off the ladder, a view toggle and refreshes hand Android nothing new", async () => {
    const handed = watchGuides()
    await open()
    await focusOn('oc-ce-24550')
    const ladderArrays = () => new Set(handed('oc-ladder-guide')).size
    const expiryArrays = () => new Set(handed('oc-expiries')).size
    const ladderBefore = ladderArrays()
    const expiryBefore = expiryArrays()
    const ladderRenders = handed('oc-ladder-guide').length
    const expiryRenders = handed('oc-expiries').length
    for (const id of ['oc-expiry-02DEC26', 'oc-expiry-09DEC26', 'oc-underlying', 'oc-view']) {
      await focusOn(id)
    }
    await press('oc-view')
    await pass(30_000)
    await pass(30_000)
    expect(chainCalls().length).toBeGreaterThanOrEqual(3)
    // both guides were made again meanwhile, each with the array it had
    expect(handed('oc-ladder-guide').length).toBeGreaterThan(ladderRenders)
    expect(handed('oc-expiries').length).toBeGreaterThan(expiryRenders)
    expect(ladderArrays()).toBe(ladderBefore)
    expect(expiryArrays()).toBe(expiryBefore)
  })

  // The ATM call takes the focus when a new chain lands only while the remote has not moved since
  // it was asked for: once the trader moves, the focus stays where the remote put it (fix 3).
  test('the first chain lands after Down to the expiries and Right twice: the focus stays on the pill the remote reached, and Down then reaches the ATM call', async () => {
    const guide = watchLadderGuide()
    oa.chain = 'hold'
    await open()
    expect(preferredIds()).toEqual(['oc-underlying'])
    await focusOn('oc-underlying')
    await move('down', 'oc-expiry-02DEC26')
    await move('right', 'oc-expiry-09DEC26')
    await move('right', 'oc-expiry-30DEC26')
    const before = new Set(preferredNow())
    oa.chain = 'ok'
    for (const release of oa.chainHeld.splice(0)) release()
    await answered()
    expect(legs()).toContain('oc-ce-24550')
    // nothing asks for the focus: it stays on 30 Dec
    expect(askedSince(before)).toEqual([])
    expect(legsPreferred()).toEqual([])
    expect(hint()).toBe(CHAIN_HINT.expiry('strikes'))
    // the ATM row is in the middle, and Down from the expiries lands on its call
    expect(shownRows()).toEqual([7, 8, 9, 10, 11, 12, 13])
    expect(guide()?.map(destOf)).toEqual([{ id: 'oc-ce-24550', mounted: true }])
  })

  // A key that moves nothing is no move: the focus is still where it was (final review (h)).
  test('Up on Underlying, with nothing above it, keeps the ask: the first chain gives its ATM call the focus', async () => {
    oa.chain = 'hold'
    await open()
    await focusOn('oc-underlying')
    await remote('up')
    await remote('left')
    const before = new Set(preferredNow())
    oa.chain = 'ok'
    for (const release of oa.chainHeld.splice(0)) release()
    await answered()
    expect(askedSince(before)).toEqual(['oc-ce-24550'])
  })

  // The rule holds whichever the app hears first, a key or the focus it moved (task 9a): the focus
  // event and the key event reach JS by different paths, so a focus that arrives first, on another
  // element than the one asked for, and the key just after it, are a move too.
  test('the first chain lands after a move whose focus the app heard before its key: the focus stays where the remote put it', async () => {
    oa.chain = 'hold'
    await open()
    await focusOn('oc-underlying')
    // Down to the expiries: the pill's focus first, then the key
    await focusOn('oc-expiry-02DEC26')
    await remote('down')
    const before = new Set(preferredNow())
    oa.chain = 'ok'
    for (const release of oa.chainHeld.splice(0)) release()
    await answered()
    expect(legs()).toContain('oc-ce-24550')
    expect(askedSince(before)).toEqual([])
    expect(legsPreferred()).toEqual([])
    expect(hint()).toBe(CHAIN_HINT.expiry('strikes'))
  })

  test('another expiry asked for, then a move whose focus is heard before its key: the new chain keeps the focus where the remote put it', async () => {
    await open()
    await focusOn('oc-ce-24550')
    await move('up', 'oc-expiry-02DEC26')
    await move('right', 'oc-expiry-09DEC26')
    oa.chain = 'hold'
    await remote('select')
    await press('oc-expiry-09DEC26')
    await focusOn('oc-expiry-30DEC26')
    await remote('right')
    const before = new Set(preferredNow())
    oa.chain = 'ok'
    for (const release of oa.chainHeld.splice(0)) release()
    await answered()
    expect(chainCalls().at(-1)?.body).toMatchObject({ expiry_date: '09DEC26' })
    expect(askedSince(before)).toEqual([])
    expect(legsPreferred()).toEqual([])
  })

  test('a key that moves nothing just after OK on an expiry keeps the ask: the new chain gives its ATM call the focus', async () => {
    await open()
    await focusOn('oc-ce-24550')
    await move('up', 'oc-expiry-02DEC26')
    await move('right', 'oc-expiry-09DEC26')
    await move('right', 'oc-expiry-30DEC26')
    oa.chain = 'hold'
    // OK on the last pill, then Right there, just after its focus: the row's end, nothing moves
    await remote('select')
    await press('oc-expiry-30DEC26')
    await remote('right')
    const before = new Set(preferredNow())
    oa.chain = 'ok'
    for (const release of oa.chainHeld.splice(0)) release()
    await answered()
    expect(chainCalls().at(-1)?.body).toMatchObject({ expiry_date: '30DEC26' })
    expect(askedSince(before)).toEqual(['oc-ce-24550'])
  })

  // Task 9a's review: the window was stamped as the focus handler began, before the render its own
  // state changes cause; on the TV a slow render pushed the key that moved the focus out of it.
  // The window starts once that render is drawn.
  test('a focus heard before its key whose render is slow on the TV: the key just after the render is still its move', async () => {
    const real = chainHook.useOptionChain
    /** How much later the clock reads after the next render of the screen: a slow TV. */
    const slow = { next: 0, offset: 0 }
    const now = performance.now.bind(performance)
    jest.spyOn(ticker, 'monotonicNow').mockImplementation(() => now() + slow.offset)
    jest.spyOn(chainHook, 'useOptionChain').mockImplementation((...a) => {
      slow.offset += slow.next
      slow.next = 0
      return real(...a)
    })
    oa.chain = 'hold'
    await open()
    await focusOn('oc-underlying')
    // Right to the view: its focus first, and its render takes longer than the window
    slow.next = FOCUS_THEN_KEY_MS + 50
    await act(async () => {
      fireEvent(screen.getByTestId('oc-view'), 'focus')
    })
    await remote('right')
    const before = new Set(preferredNow())
    oa.chain = 'ok'
    for (const release of oa.chainHeld.splice(0)) release()
    await answered()
    expect(legs()).toContain('oc-ce-24550')
    expect(askedSince(before)).toEqual([])
    expect(legsPreferred()).toEqual([])
  })

  // Ruling M3-R3 (Claude's, task 9b, from the owner's TV: 11 presses of Up from the ATM leg to the
  // expiries of a 20-strike chain): the Menu key reaches the screen's header, as on the chart.
  test("Menu gives the shown expiry's pill the focus from the ladder; with no pills, Underlying; never while the picker is open (ruling M3-R3)", async () => {
    const menu = () =>
      act(() => {
        for (const action of [0, 1])
          for (const k of [...keys]) k({ eventType: 'menu', eventKeyAction: action })
      })
    await open()
    await focusOn('oc-ce-24550')
    let before = new Set(preferredNow())
    await menu()
    await pass(20)
    expect(askedSince(before)).toEqual(['oc-expiry-02DEC26'])
    await focusOn('oc-expiry-02DEC26')
    expect(hint()).toBe(CHAIN_HINT.expiry('strikes'))
    // another expiry shown: Menu from its ladder reaches that one
    await press('oc-expiry-09DEC26')
    await answered()
    await focusOn('oc-ce-24550')
    before = new Set(preferredNow())
    await menu()
    await pass(20)
    expect(askedSince(before)).toEqual(['oc-expiry-09DEC26'])
    // the picker open: Menu is nothing (the picker keeps the focus)
    await focusOn('oc-underlying')
    await press('oc-underlying')
    expect(screen.getByTestId('oc-picker')).toBeTruthy()
    before = new Set(preferredNow())
    await menu()
    await pass(20)
    expect(askedSince(before).filter((id) => id.startsWith('oc-expiry-'))).toEqual([])
  })

  // Task 9b fix round 1 (its review): the pill Menu asked keeps its key, whichever pill is shown
  // later, so OK on another pill never makes the focused pill again. A focused view that leaves the
  // tree loses the focus on Android: the row's guide hands it to its first pill.
  test('after Menu, OK on another expiry keeps the pressed pill: it is not made again and nothing new asks for the focus until its chain lands', async () => {
    const menu = () =>
      act(() => {
        for (const action of [0, 1])
          for (const k of [...keys]) k({ eventType: 'menu', eventKeyAction: action })
      })
    await open()
    await focusOn('oc-ce-24550')
    let before = new Set(preferredNow())
    await menu()
    await pass(20)
    expect(askedSince(before)).toEqual(['oc-expiry-02DEC26'])
    // the shown pill takes the focus (the ask is spent), then Right to the next pill
    await focusOn('oc-expiry-02DEC26')
    await move('right', 'oc-expiry-09DEC26')
    const pill = screen.getByTestId('oc-expiry-09DEC26')
    const shownPill = screen.getByTestId('oc-expiry-02DEC26')
    // OK on it while its chain is read: the pill shown moves to it, and neither pill is made again
    oa.chain = 'hold'
    before = new Set(preferredNow())
    await press('oc-expiry-09DEC26')
    expect(screen.getByTestId('oc-expiry-09DEC26')).toBe(pill)
    expect(screen.getByTestId('oc-expiry-02DEC26')).toBe(shownPill)
    expect(askedSince(before)).toEqual([])
    // its chain lands: the ATM leg is asked for the focus (OK is no move), the pill still the same
    oa.chain = 'ok'
    for (const release of oa.chainHeld.splice(0)) release()
    await answered()
    expect(chainCalls().at(-1)?.body).toMatchObject({ expiry_date: '09DEC26' })
    expect(askedSince(before)).toEqual(['oc-ce-24550'])
    expect(screen.getByTestId('oc-expiry-09DEC26')).toBe(pill)
    // Menu again reaches the pill now shown, made again and preferred (a new ask)
    await focusOn('oc-ce-24550')
    before = new Set(preferredNow())
    await menu()
    await pass(20)
    expect(askedSince(before)).toEqual(['oc-expiry-09DEC26'])
    expect(screen.getByTestId('oc-expiry-09DEC26')).not.toBe(pill)
  })

  test('Menu with no expiry pill shown (an underlying with no expiries) gives Underlying the focus (ruling M3-R3)', async () => {
    const menu = () =>
      act(() => {
        for (const action of [0, 1])
          for (const k of [...keys]) k({ eventType: 'menu', eventKeyAction: action })
      })
    oa.expiries = { NIFTY: [] }
    await open()
    expect(screen.getByTestId('oc-change-underlying')).toBeTruthy()
    await focusOn('oc-change-underlying')
    const before = new Set(preferredNow())
    await menu()
    await pass(20)
    expect(askedSince(before)).toEqual(['oc-underlying'])
  })

  test('a key long after a focus no key made is a key of its own: one that moves nothing keeps the ask', async () => {
    oa.chain = 'hold'
    await open()
    await focusOn('oc-underlying')
    // a focus no key made (Android places it), and well after it Right, which moves nothing
    await focusOn('oc-view')
    await pass(FOCUS_THEN_KEY_MS)
    await remote('right')
    const before = new Set(preferredNow())
    oa.chain = 'ok'
    for (const release of oa.chainHeld.splice(0)) release()
    await answered()
    expect(askedSince(before)).toEqual(['oc-ce-24550'])
  })

  // The problem's button follows the ATM rule: once the remote moved, it does not pull the focus
  // (final review (i)); with no move it takes it.
  test('a problem that comes after the remote moved leaves the focus where the remote put it; with no move its button takes it', async () => {
    oa.chain = 'hold'
    await open()
    await focusOn('oc-underlying')
    await move('down', 'oc-expiry-09DEC26')
    const before = new Set(preferredNow())
    oa.chain = 'empty'
    for (const release of oa.chainHeld.splice(0)) release()
    await answered()
    expect(screen.getByTestId('oc-retry')).toBeTruthy()
    expect(askedSince(before)).toEqual([])
  })

  test('another expiry asked for, then a move before its chain lands: the new chain keeps the focus where the remote put it', async () => {
    await open()
    await focusOn('oc-ce-24550')
    await move('up', 'oc-expiry-02DEC26')
    await move('right', 'oc-expiry-09DEC26')
    oa.chain = 'hold'
    await remote('select')
    await press('oc-expiry-09DEC26')
    await move('right', 'oc-expiry-30DEC26')
    const before = new Set(preferredNow())
    oa.chain = 'ok'
    for (const release of oa.chainHeld.splice(0)) release()
    await answered()
    expect(chainCalls().at(-1)?.body).toMatchObject({ expiry_date: '09DEC26' })
    expect(askedSince(before)).toEqual([])
    expect(legsPreferred()).toEqual([])
  })

  test("OK is not a move, nor are the moves before it: OK on another expiry, its key heard before and after the press, and the new chain's ATM call takes the focus", async () => {
    await open()
    await focusOn('oc-ce-24550')
    await move('up', 'oc-expiry-02DEC26')
    await move('right', 'oc-expiry-09DEC26')
    oa.chain = 'hold'
    await remote('select')
    await press('oc-expiry-09DEC26')
    await remote('select')
    const before = new Set(preferredNow())
    oa.chain = 'ok'
    for (const release of oa.chainHeld.splice(0)) release()
    await answered()
    expect(chainCalls().at(-1)?.body).toMatchObject({ expiry_date: '09DEC26' })
    expect(askedSince(before)).toEqual(['oc-ce-24550'])
  })

  // OK on the shown expiry asks for the ATM's call, or its put when the strike lists no call, as
  // the first chain does: a leg that is not there takes no focus (fix 4).
  test('OK on the shown expiry gives the focus to the ATM put when the ATM strike lists no call', async () => {
    oa.noLeg = new Set(['24550:ce'])
    await open()
    expect(preferredIds()).toEqual(['oc-pe-24550'])
    await focusOn('oc-pe-24550')
    await focusOn('oc-pe-24600')
    await focusOn('oc-expiry-02DEC26')
    const before = new Set(preferredNow())
    await press('oc-expiry-02DEC26')
    expect(askedSince(before)).toEqual(['oc-pe-24550'])
    expect(chainCalls()).toHaveLength(1)
  })

  // The keyboard's Done in the picker searches again when the last answer failed, as the symbol
  // search's does (fix 6).
  test("the picker's Done searches again after a failed search, at once", async () => {
    oa.search.BAD = 'fail'
    await open()
    await press('oc-underlying')
    await fireEvent.changeText(screen.getByTestId('oc-picker-field-input'), 'BAD')
    await pass(400)
    await answered()
    expect(screen.getByTestId('oc-picker-retry')).toBeTruthy()
    const searches = () => calls.filter((c) => c.url.endsWith('/api/v1/search')).length
    const before = searches()
    oa.search.BAD = [searchRow('BAD', 'NSE')]
    await fireEvent(screen.getByTestId('oc-picker-field-input'), 'submitEditing')
    await answered()
    expect(searches()).toBe(before + 1)
    expect(screen.queryByTestId('oc-picker-retry')).toBeNull()
    expect(text('oc-picker-row-0')).toBe('BAD · NFO')
    // a fresh answer for the same words: Done sends nothing more
    await fireEvent(screen.getByTestId('oc-picker-field-input'), 'submitEditing')
    await answered()
    expect(searches()).toBe(before + 1)
  })

  // Design 5.0: readable from 3 m in light and dark. The in-the-money halves are shaded with a fill
  // that tells from the others' (at least 1.25:1), every 20 sp number on either fill is at least
  // 4.5:1, and the ATM strike is marked in a colour the focus ring reads against (fix 8).
  describe.each(['light', 'dark'] as const)('in the %s theme', (scheme) => {
    const c = tokens[scheme]
    const ring = buildTheme(scheme).focus

    test('the in-the-money fill tells from the others, every number reads on both, and the ATM strike is not the focus ring', () => {
      const l = ladderTokens[scheme]
      expect(contrast(l.itm, c.card)).toBeGreaterThanOrEqual(1.25)
      for (const fill of [l.itm, c.card]) {
        for (const words of [c.cardForeground, l.profit, l.loss]) {
          expect({ fill, words, reads: contrast(words, fill) >= 4.5 }).toEqual({
            fill,
            words,
            reads: true,
          })
        }
      }
      // the ATM strike: its words read on it, the ring reads against it, and it is marked
      expect(contrast(l.onAtm, l.atm)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(l.atm, ring)).toBeGreaterThanOrEqual(3)
      expect(l.atm).not.toBe(ring)
      expect(contrast(l.atm, c.background)).toBeGreaterThanOrEqual(2)
    })

    test('drawn so: the calls below the spot and the puts above it on the in-the-money fill, the others on the card, the ATM strike on its own colour, a change in the ladder shades', async () => {
      const l = ladderTokens[scheme]
      await open({ scheme })
      const fill = (id: string) => flat(id).backgroundColor
      // the spot is 24567.8: 24500's call and 24600's put are in the money
      expect(fill('oc-ce-24500')).toBe(l.itm)
      expect(fill('oc-pe-24600')).toBe(l.itm)
      expect(fill('oc-ce-24600')).toBe(c.card)
      expect(fill('oc-pe-24500')).toBe(c.card)
      expect(fill('oc-strike-24550')).toBe(l.atm)
      expect(StyleSheet.flatten(screen.getByText('24,550').props.style).color).toBe(l.onAtm)
      // a rise in the ladder's profit shade, a fall in its loss shade
      const leg = legOf(24550, 'ce')
      expect(flat('oc-ce-24550-change').color).toBe(l.profit)
      await act(() => {
        sock?.serverSend({
          type: 'market_data',
          symbol: leg.symbol,
          exchange: 'NFO',
          mode: 1,
          data: { ltp: leg.prev_close - 5 },
        })
      })
      await pass(300)
      expect(flat('oc-ce-24550-change').color).toBe(l.loss)
    })
  })

  // A 40-character underlying (all chainTargetOf accepts) never pushes the spot or View off the
  // header: Underlying gives up width, its label ending in an ellipsis (fix 9; the arithmetic is
  // layout.test.ts's).
  test("with a 40-character underlying, Underlying gives up width (one line, an ellipsis) and the header's other parts keep theirs", async () => {
    const long = 'W'.repeat(40)
    oa.expiries[long] = []
    await open({ params: { exchange: 'NSE', symbol: long } })
    expect(text('oc-underlying')).toBe(`Underlying: ${long}`)
    expect(flat('oc-underlying')).toEqual(expect.objectContaining({ flexShrink: 1, minWidth: 0 }))
    expect(screen.getByText(`Underlying: ${long}`).props.numberOfLines).toBe(1)
    expect(flat('oc-view').flexShrink ?? 0).toBe(0)
    // laid out as the TV does, in Roboto at body size: Underlying alone gives up width
    const header = screen.getByTestId('oc-header')
    const room = 864 - 2 * Number(flat('oc-header').paddingHorizontal)
    const edge = (id: string) =>
      2 * Number(flat(id).paddingHorizontal) + 2 * Number(flat(id).borderWidth)
    const widths = flexRow(
      [
        {
          basis: textWidth(`Underlying: ${long}`, size.body) + edge('oc-underlying'),
          shrink: 1,
          min: edge('oc-underlying'),
        },
        { basis: textWidth('--', size.body), shrink: 0, min: 0 },
        { basis: 0, shrink: 1, min: 0 },
        { basis: textWidth('View: Prices', size.body) + edge('oc-view'), shrink: 0, min: 0 },
      ],
      room - (header.children.length - 1) * Number(flat('oc-header').gap),
    )
    expect(header.children).toHaveLength(4)
    expect(widths[0]).toBeLessThan(textWidth(`Underlying: ${long}`, size.body))
    expect(widths[0]).toBeGreaterThan(textWidth('Underlying: NIFTY', size.body))
  })
})

describe('Monitor size (Tizen, 1920 x 1080; contributor, 10 Dec 2026: "20 rows, both views")', () => {
  beforeEach(() => {
    mockScreen.size = 'monitor'
  })
  afterEach(() => {
    mockScreen.size = null
  })

  test('while the first reads are out: 20 empty rows, both views in the head, no view to switch, laid out at the screen’s size', async () => {
    oa.expiries.NIFTY = 'hold'
    await open()
    expect(screen.queryAllByTestId(/^oc-frame-\d+$/)).toHaveLength(20)
    expect(text('oc-head')).toBe(
      'VegaThetaGammaDeltaOIIVChangeLTPStrikeLTPChangeIVOIDeltaGammaThetaVega',
    )
    expect(screen.queryByTestId('oc-view')).toBeNull()
    // not the TV's design scaled up (Screen's tvSize)
    expect(screen.queryByTestId('screen-tv-size')).toBeNull()
    // Underlying is alone in the header: its hint offers no Left/Right
    await focusOn('oc-underlying')
    expect(hint()).toBe('OK: change underlying · Back: return to chart')
    oa.held[0]?.()
    await answered()
    expect(screen.queryAllByTestId(/^oc-frame-\d+$/)).toHaveLength(0)
    expect(preferredIds()).toEqual(['oc-ce-24550'])
  })

  test("20 rows around the ATM row, and each leg's Greeks and prices: the call's outer to inner, the put's mirrored", async () => {
    await open({ params: { exchange: 'NSE_INDEX', symbol: 'NIFTY' } })
    // 9 strikes either side: the 19 strikes and the spot's row the 20 rows hold
    expect(chainCalls().map((c) => (c.body as { strike_count?: number }).strike_count)).toEqual([9])
    // the fake server's 21 strikes and the spot's row: the ATM row (item 10) centred in 20
    expect(shownRows()).toEqual(Array.from({ length: 20 }, (_, i) => i))
    const keys = (side: 'ce' | 'pe') =>
      screen
        .queryAllByTestId(new RegExp(`^oc-${side}-24550-[a-z]+$`))
        .map((n) => String(n.props.testID).replace(`oc-${side}-24550-`, ''))
    const callSide = ['vega', 'theta', 'gamma', 'delta', 'oi', 'iv', 'change', 'ltp']
    expect(keys('ce')).toEqual(callSide)
    expect(keys('pe')).toEqual([...callSide].reverse())
    const leg = legOf(24550, 'ce')
    expect(text('oc-ce-24550-ltp')).toBe(fmtPrice(leg.ltp))
    expect(text('oc-ce-24550-delta')).toBe(fmtPrice(leg.delta, GREEK_DP.delta))
  })
})

// Samsung at TV size (contributor, 10 Dec 2026: "the option chain can use the full page width
// available"): the chain keeps TIZEN_TV_SIDES of the side safe area and its columns widen to fill
// the rest. Android TV (no screen size) keeps the 48 dp safe area and the columns' TV widths.
describe('Samsung at TV size: the chain uses the screen’s width', () => {
  afterEach(() => {
    mockScreen.size = null
  })
  const widths = (side: 'ce' | 'pe') =>
    ['oi', 'iv', 'change', 'ltp'].map((k) => flat(`oc-${side}-24550-${k}`).width)

  test('the side safe area drops to 8 dp and every column widens, the view still switches', async () => {
    mockScreen.size = 'tv'
    await open({ params: { exchange: 'NSE_INDEX', symbol: 'NIFTY' } })
    expect(flat('screen').paddingHorizontal).toBe(TIZEN_TV_SIDES)
    expect(flat('oc-head').width).toBe(TIZEN_TV_FIT.used.width)
    expect(widths('ce')).toEqual([80, 80, 106, 106])
    expect(widths('pe')).toEqual([80, 80, 106, 106])
    expect(screen.getByTestId('oc-view')).toBeTruthy()
    expect(chainCalls().map((c) => (c.body as { strike_count?: number }).strike_count)).toEqual([3])
    expect(shownRows()).toHaveLength(TIZEN_TV_FIT.rows)
  })

  test('on Android TV the safe area and the columns stay as they were', async () => {
    await open({ params: { exchange: 'NSE_INDEX', symbol: 'NIFTY' } })
    expect(flat('screen').paddingHorizontal).toBe(48)
    expect(flat('oc-head').width).toBe(TV_FIT.used.width)
    expect(widths('ce')).toEqual([68, 68, 94, 94])
  })
})
