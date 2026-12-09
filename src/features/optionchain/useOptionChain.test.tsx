// The option chain's reads (TV design 5.4; Milestone 3, task 7): the underlying's expiries, then the
// shown expiry's chain with the server's Greeks, polled every 30,000 ms while the feed is live and
// at the polling rate otherwise, never while the options exchange is closed or the screen is
// hidden. The list of expiries is read again as the phone keeps it fresh: after 15 minutes, at the
// IST day change and, when empty, every 30 seconds, while the screen is active. Every case pins the
// clock: no result depends on the hour CI runs at.
import { act, renderHook } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import type { z } from 'zod'
import { ApiError, userMessage } from '~/core/http/errors'
import { isExchangeOpen } from '~/core/realtime/marketHours'
import { createPollingEngine } from '~/core/realtime/polling'
import type { FeedState } from '~/core/realtime/types'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { useConnection } from '~/core/services/connection'
import { type Services, ServicesProvider } from '~/core/services/services'
import { type OptionChain, OptionChainSchema } from '~/market/options/schemas'
import type { ChainTarget } from '~/market/options/target'
import { chainReply } from '../../../test/helpers/chains'
import { expectLog, keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import { EXPIRY_EMPTY_RECHECK_MS, EXPIRY_FRESH_MS } from './model'
import { type OptionChainView, READ_FAILED, useOptionChain } from './useOptionChain'

jest.mock('~/core/realtime/useScreenActive', () => ({ useScreenActive: jest.fn(() => true) }))

/** Tuesday 2026-12-01 10:42:13 IST, NSE open (the plan's clock). */
const NOW = Date.UTC(2026, 11, 1, 5, 12, 13)
/** Tuesday 2026-12-01 18:00 IST: NFO closed, MCX open. */
const EVENING = Date.UTC(2026, 11, 1, 12, 30)
/** Wednesday 2026-12-02 00:00 IST: the server's next day. */
const MIDNIGHT = Date.UTC(2026, 11, 1, 18, 30)

const HOME = 'http://192.168.1.20:5000'
const TUNNEL = 'https://algo.example.com'
const NIFTY: ChainTarget = { optionsExchange: 'NFO', underlying: 'NIFTY' }
const CRUDEOIL: ChainTarget = { optionsExchange: 'MCX', underlying: 'CRUDEOIL' }
const RELIANCE: ChainTarget = { optionsExchange: 'NFO', underlying: 'RELIANCE' }
const EXPIRIES = ['02-DEC-26', '09-DEC-26', '30-DEC-26']

type Call = { id: string; body: Record<string, unknown>; signal: AbortSignal | undefined }

/**
 * The server behind the API: `/expiry` per underlying (an Error is thrown), `/optionchain` with
 * the server's Greeks and an LTP bump per call so two replies tell apart, and the calendar routes
 * useMarketOpen reads (no rows: the server's default hours). With `hold`, each chain reply waits
 * for the test to release it; an expiry in `gone` (DDMMMYY) has no strikes left (the server's 404
 * once the master contract is reloaded without it).
 */
function fakeServer() {
  const calls: Call[] = []
  const expiries: Record<string, string[] | Error> = {
    NIFTY: EXPIRIES,
    CRUDEOIL: ['16-DEC-26', '18-JAN-27'],
    RELIANCE: EXPIRIES,
  }
  const o = { hold: false, holdExpiry: false, chainError: null as unknown, gone: [] as string[] }
  const held: (() => void)[] = []
  const heldExpiry: (() => void)[] = []
  let chainCalls = 0
  const api = {
    async call<T>(
      id: string,
      body: Record<string, unknown>,
      schema: z.ZodType<T>,
      opts?: { signal?: AbortSignal },
    ): Promise<T> {
      calls.push({ id, body, signal: opts?.signal })
      switch (id) {
        case 'intervals':
          return schema.parse({ status: 'success', data: { minutes: ['1m'] } })
        case 'market/holidays':
        case 'market/timings':
          return schema.parse({ status: 'success', data: [] })
        case 'expiry': {
          if (o.holdExpiry) await new Promise<void>((release) => heldExpiry.push(release))
          const list = expiries[String(body.symbol)] ?? []
          if (list instanceof Error) throw list
          return schema.parse({ status: 'success', data: list })
        }
        case 'optionchain': {
          const bump = chainCalls++
          if (o.hold) await new Promise<void>((release) => held.push(release))
          if (o.chainError) throw o.chainError
          const expiry = String(body.expiry_date)
          if (o.gone.includes(expiry)) {
            throw new ApiError({ kind: 'Server', status: 404, endpoint: 'optionchain' })
          }
          return schema.parse(
            chainReply({ underlying: String(body.underlying), expiry, bump, greeks: true }),
          )
        }
      }
      throw new Error(`unexpected call ${id}`)
    },
  }
  const of = (...ids: string[]) => calls.filter((c) => ids.includes(c.id))
  return { api, expiries, o, held, heldExpiry, of }
}

type Props = { target: ChainTarget; expiry: string | null }

async function setup(
  o: {
    target?: ChainTarget
    expiry?: string | null
    origin?: string
    feed?: FeedState
    server?: ReturnType<typeof fakeServer>
    /** Strikes either side of the ATM the chain asks for: the screen's (3 at TV size). */
    strikes?: number
  } = {},
) {
  const server = o.server ?? fakeServer()
  const polling = createPollingEngine({
    api: server.api,
    store: { put: () => {} },
    isLive: () => false,
    network: () => 'home',
    now: () => Date.now(),
    isExchangeOpen,
  })
  const services = {
    api: server.api,
    polling,
    profile: { get: () => ({ restOrigin: o.origin ?? HOME }) },
  } as unknown as Services
  useConnection.getState().set({ feed: o.feed ?? 'live' })
  const views: OptionChainView[] = []
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ServicesProvider value={services}>{children}</ServicesProvider>
  )
  const h = await renderHook(
    (p: Props) => {
      const v = useOptionChain(p.target, p.expiry, o.strikes ?? 3)
      views.push(v)
      return v
    },
    { initialProps: { target: o.target ?? NIFTY, expiry: o.expiry ?? null }, wrapper },
  )
  const chains = () => server.of('optionchain').length
  const consumers = () => polling.stats().consumers
  return { ...h, server, polling, views, chains, consumers }
}

const settle = () => act(async () => {})
const advance = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms))
/**
 * Hours pass a minute at a time: one `act` renders only at its end, where the app renders each
 * change (a market opening, a list read again) as it comes.
 */
async function walk(ms: number) {
  for (let left = ms; left > 0; left -= 60_000) await advance(Math.min(60_000, left))
}
const setFeed = (feed: FeedState) => act(() => useConnection.getState().set({ feed }))

/** The chain shown, or a failure naming what shows instead. */
function shown(v: OptionChainView): {
  chain: OptionChain
  at: number
  refreshFailedAt: number | null
} {
  if (v.chain.kind !== 'ready') throw new Error(`no chain: ${v.chain.kind}`)
  return v.chain
}

beforeEach(() => {
  jest.useFakeTimers({ now: NOW })
  jest.mocked(useScreenActive).mockReturnValue(true)
  keepExpectedLogs()
})
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
  useConnection.getState().reset()
})

test("reads the expiries, then the nearest expiry's chain with with_greeks true and the screen's strike_count; the ATM call's IV, delta, gamma, theta and vega are the reply's", async () => {
  const h = await setup()
  await settle()
  expect(h.server.of('expiry', 'optionchain').map((c) => [c.id, c.body])).toEqual([
    ['expiry', { symbol: 'NIFTY', exchange: 'NFO', instrumenttype: 'options' }],
    [
      'optionchain',
      {
        underlying: 'NIFTY',
        exchange: 'NFO',
        expiry_date: '02DEC26',
        strike_count: 3,
        with_greeks: true,
      },
    ],
  ])
  const v = h.result.current
  expect(v.expiries).toEqual({ kind: 'ready', list: EXPIRIES })
  expect(v.expiry).toBe('02-DEC-26')
  const s = shown(v)
  expect(s.at).toBe(NOW)
  expect(s.refreshFailedAt).toBeNull()
  expect(s.chain.greeks_included).toBe(true)
  const reply = OptionChainSchema.parse(chainReply({ greeks: true }))
  const want = reply.chain.find((r) => r.strike === reply.atm_strike)?.ce
  const got = s.chain.chain.find((r) => r.strike === s.chain.atm_strike)?.ce
  if (!want || !got) throw new Error('no ATM call')
  const greeks = (l: typeof got) => [l.implied_volatility, l.delta, l.gamma, l.theta, l.vega]
  expect(greeks(got)).toEqual(greeks(want))
  // the server's rounding: IV 2 dp, delta 4, gamma 6, theta 4, vega 4
  const dp = [2, 4, 6, 4, 4]
  greeks(got).forEach((g, i) => {
    expect(typeof g).toBe('number')
    expect(g).toBe(Number((g as number).toFixed(dp[i])))
  })
  // a picked expiry the list holds is shown, in either form
  await h.rerender({ target: NIFTY, expiry: '09DEC26' })
  await settle()
  expect(h.result.current.expiry).toBe('09-DEC-26')
  expect(h.server.of('optionchain').at(-1)?.body.expiry_date).toBe('09DEC26')
  // one it does not hold shows the nearest
  await h.rerender({ target: NIFTY, expiry: '31-DEC-26' })
  await settle()
  expect(h.result.current.expiry).toBe('02-DEC-26')
})

test('switching the expiry twice fast shows only the last reply', async () => {
  const server = fakeServer()
  server.o.hold = true
  const h = await setup({ server })
  await settle()
  server.held[0]?.()
  await settle()
  expect(shown(h.result.current).chain.expiry_date).toBe('02DEC26')

  await h.rerender({ target: NIFTY, expiry: '09-DEC-26' })
  await settle()
  // the new expiry's chain is loading: no rows of the expiry before
  expect(h.result.current.expiry).toBe('09-DEC-26')
  expect(h.result.current.chain).toEqual({ kind: 'loading' })
  await h.rerender({ target: NIFTY, expiry: '30-DEC-26' })
  await settle()
  expect(server.held).toHaveLength(3)

  const from = h.views.length
  // the last reply lands first, then the one before it
  server.held[2]?.()
  await settle()
  expect(shown(h.result.current).chain.expiry_date).toBe('30DEC26')
  server.held[1]?.()
  await settle()
  expect(shown(h.result.current).chain.expiry_date).toBe('30DEC26')
  const dates = h.views
    .slice(from)
    .map((v) => (v.chain.kind === 'ready' ? v.chain.chain.expiry_date : v.chain.kind))
  expect(dates).not.toContain('09DEC26')
})

test('live: the chain every 30,000 ms; polling home: 5,000; tunnel: 10,000; the screen hidden: none', async () => {
  const cases: [string, { feed: FeedState; origin: string; hidden?: boolean }, number | null][] = [
    ['live', { feed: 'live', origin: HOME }, 30_000],
    ['live on a tunnel', { feed: 'live', origin: TUNNEL }, 30_000],
    ['polling home', { feed: 'polling', origin: HOME }, 5_000],
    ['polling tunnel', { feed: 'polling', origin: TUNNEL }, 10_000],
    ['hidden', { feed: 'live', origin: HOME, hidden: true }, null],
  ]
  for (const [name, c, every] of cases) {
    jest.mocked(useScreenActive).mockReturnValue(!c.hidden)
    const t0 = Date.now()
    const h = await setup(c)
    await settle()
    // the chain is read once when the screen opens
    expect([name, h.chains()]).toEqual([name, 1])
    if (every === null) {
      await advance(120_000)
      expect([name, h.chains(), h.consumers()]).toEqual([name, 1, 0])
    } else {
      expect([name, h.consumers()]).toEqual([name, 1])
      await advance(every - 1)
      expect([name, h.chains()]).toEqual([name, 1])
      await advance(1)
      expect([name, h.chains()]).toEqual([name, 2])
      await advance(every)
      expect([name, h.chains()]).toEqual([name, 3])
      // each refresh is the chain shown
      expect(shown(h.result.current).at).toBe(t0 + 2 * every)
    }
    await h.unmount()
    // leaving the screen stops the poll
    expect([name, h.consumers()]).toEqual([name, 0])
  }
})

test('the feed going to polling moves the chain poll from 30,000 to 5,000 ms, and back to live moves it to 30,000', async () => {
  const h = await setup({ feed: 'live' })
  await settle()
  await advance(30_000)
  expect(h.chains()).toBe(2)
  await setFeed('polling')
  await advance(4_999)
  expect(h.chains()).toBe(2)
  await advance(1)
  expect(h.chains()).toBe(3)
  await advance(5_000)
  expect(h.chains()).toBe(4)
  await setFeed('live')
  await advance(29_999)
  expect(h.chains()).toBe(4)
  await advance(1)
  expect(h.chains()).toBe(5)
  // one consumer all along
  expect(h.consumers()).toBe(1)
})

test('NFO at 18:00 IST: one read and no poll; MCX (CRUDEOIL) at 18:00 IST: polled', async () => {
  jest.setSystemTime(EVENING)
  const nfo = await setup({ target: NIFTY })
  await settle()
  expect(nfo.chains()).toBe(1)
  expect(nfo.result.current.chain.kind).toBe('ready')
  await advance(120_000)
  expect(nfo.chains()).toBe(1)
  expect(nfo.consumers()).toBe(0)
  // a new expiry is read once too
  await nfo.rerender({ target: NIFTY, expiry: '09-DEC-26' })
  await settle()
  await advance(120_000)
  expect(nfo.chains()).toBe(2)
  await nfo.unmount()

  const mcx = await setup({ target: CRUDEOIL, strikes: 9 })
  await settle()
  expect(mcx.server.of('expiry', 'optionchain').map((c) => c.body)).toEqual([
    { symbol: 'CRUDEOIL', exchange: 'MCX', instrumenttype: 'options' },
    {
      underlying: 'CRUDEOIL',
      exchange: 'MCX',
      expiry_date: '16DEC26',
      strike_count: 9,
      with_greeks: true,
    },
  ])
  expect(mcx.consumers()).toBe(1)
  await advance(30_000)
  expect(mcx.chains()).toBe(2)
})

test('a failed refresh keeps the rows and sets refreshFailedAt', async () => {
  const failed = expectLog('info', /\[optionchain\] chain refresh failed: Network$/)
  const h = await setup()
  await settle()
  const first = shown(h.result.current)
  h.server.o.chainError = new ApiError({ kind: 'Network', status: 0, endpoint: 'optionchain' })
  await advance(30_000)
  const kept = shown(h.result.current)
  expect(kept.chain).toBe(first.chain)
  expect(kept.at).toBe(NOW)
  expect(kept.refreshFailedAt).toBe(NOW + 30_000)
  expect(failed).toHaveLength(1)
  // the poll goes on, and the next reply clears the failure
  h.server.o.chainError = null
  await advance(30_000)
  const next = shown(h.result.current)
  expect(next.chain).not.toBe(first.chain)
  expect(next.at).toBe(NOW + 60_000)
  expect(next.refreshFailedAt).toBeNull()
})

test('no expiries: ready with list []; retry() reads the list again', async () => {
  const server = fakeServer()
  server.expiries.RELIANCE = []
  const h = await setup({ target: RELIANCE, server })
  await settle()
  expect(h.result.current.expiries).toEqual({ kind: 'ready', list: [] })
  expect(h.result.current.expiry).toBeNull()
  expect(h.result.current.chain).toEqual({ kind: 'loading' })
  expect(h.chains()).toBe(0)
  expect(h.consumers()).toBe(0)

  server.expiries.RELIANCE = ['30-DEC-26']
  await act(() => h.result.current.retry())
  await settle()
  expect(server.of('expiry')).toHaveLength(2)
  expect(h.result.current.expiries).toEqual({ kind: 'ready', list: ['30-DEC-26'] })
  expect(shown(h.result.current).chain.expiry_date).toBe('30DEC26')
})

test('a failed first read: failed with userMessage', async () => {
  const lines = expectLog('info', /\[optionchain\] (expiries|chain) read failed: \w+$/)
  // the expiries
  const server = fakeServer()
  const down = new ApiError({ kind: 'Network', status: 0, endpoint: 'expiry' })
  server.expiries.NIFTY = down
  const h = await setup({ server })
  await settle()
  expect(h.result.current.expiries).toEqual({ kind: 'failed', message: userMessage(down) })
  expect(h.result.current.chain).toEqual({ kind: 'loading' })
  expect(h.chains()).toBe(0)
  server.expiries.NIFTY = EXPIRIES
  const from = h.views.length
  await act(() => h.result.current.retry())
  await settle()
  // the list is read again, the screen's layout showing meanwhile
  expect(h.views.slice(from).map((v) => v.expiries.kind)).toEqual(
    expect.arrayContaining(['loading', 'ready']),
  )
  expect(h.result.current.expiries).toEqual({ kind: 'ready', list: EXPIRIES })
  expect(shown(h.result.current).chain.expiry_date).toBe('02DEC26')
  await h.unmount()

  // the chain: no poll until it reads, and Try again reads it again
  const out = new ApiError({ kind: 'BrokerLoggedOut', status: 401, endpoint: 'optionchain' })
  const refused = fakeServer()
  refused.o.chainError = out
  const c = await setup({ server: refused })
  await settle()
  expect(c.result.current.chain).toEqual({ kind: 'failed', message: userMessage(out) })
  await advance(60_000)
  expect(c.chains()).toBe(1)
  expect(c.consumers()).toBe(0)
  c.server.o.chainError = null
  const before = c.views.length
  await act(() => c.result.current.retry())
  await settle()
  expect(c.views.slice(before).map((v) => v.chain.kind)).toEqual(
    expect.arrayContaining(['loading', 'ready']),
  )
  expect(shown(c.result.current).chain.expiry_date).toBe('02DEC26')
  expect(c.chains()).toBe(2)
  expect(c.consumers()).toBe(1)
  await c.unmount()

  // a failure that is not the server's
  const broken = fakeServer()
  broken.o.chainError = new TypeError('Network request failed')
  const t = await setup({ server: broken })
  await settle()
  expect(t.result.current.chain).toEqual({ kind: 'failed', message: READ_FAILED })
  expect(lines).toHaveLength(3)
})

describe('the list of expiries stays current while the screen is open', () => {
  /** Wednesday 2026-12-02 09:14:00 IST, a minute before NFO opens. */
  const BEFORE_OPEN = Date.UTC(2026, 11, 2, 3, 44)
  /** Wednesday 2026-12-02 09:16:00 IST. */
  const AFTER_OPEN = Date.UTC(2026, 11, 2, 3, 46)
  const kinds = (vs: OptionChainView[]) => vs.map((v) => `${v.expiries.kind}/${v.chain.kind}`)

  test('left open overnight across an expiry: the list is read again at the IST day change, and the next session polls the next expiry', async () => {
    // 18:07:30 IST: the 15 minutes do not land on the midnight
    const opened = EVENING + 450_000
    jest.setSystemTime(opened)
    const server = fakeServer()
    server.expiries.NIFTY = ['01-DEC-26', '09-DEC-26']
    const h = await setup({ server })
    await settle()
    expect(h.result.current.expiry).toBe('01-DEC-26')
    expect(shown(h.result.current).chain.expiry_date).toBe('01DEC26')
    // the server's midnight: it lists the next expiry only, and has no strikes for the one gone
    await walk(MIDNIGHT - 1 - opened)
    // read again every 15 minutes through the evening, the last one at 23:52:30
    expect(server.of('expiry')).toHaveLength(1 + 23)
    server.expiries.NIFTY = ['09-DEC-26']
    server.o.gone = ['01DEC26']
    const reads = server.of('expiry').length
    await advance(1)
    await settle()
    expect(server.of('expiry')).toHaveLength(reads + 1)
    expect(h.result.current.expiries).toEqual({ kind: 'ready', list: ['09-DEC-26'] })
    expect(h.result.current.expiry).toBe('09-DEC-26')
    // 09:16 IST: the session's poll reads the next expiry, and no read of the one gone fails
    await walk(AFTER_OPEN - MIDNIGHT)
    await settle()
    const codes = server.of('optionchain').map((c) => c.body.expiry_date)
    expect(codes.filter((c) => c === '01DEC26')).toHaveLength(1)
    // read at the day change, then polled from 09:15
    expect(codes.filter((c) => c === '09DEC26').length).toBeGreaterThanOrEqual(2)
    expect(codes.at(-1)).toBe('09DEC26')
    const s = shown(h.result.current)
    expect(s.chain.expiry_date).toBe('09DEC26')
    expect(s.at).toBeGreaterThan(Date.UTC(2026, 11, 2, 3, 45))
    expect(s.refreshFailedAt).toBeNull()
  })

  test("an empty list (the server's morning reload) is read again every 30,000 ms while the screen is active, and at once when it shows again", async () => {
    const server = fakeServer()
    server.expiries.NIFTY = []
    const h = await setup({ server })
    await settle()
    expect(h.result.current.expiries).toEqual({ kind: 'ready', list: [] })
    const from = h.views.length
    await advance(EXPIRY_EMPTY_RECHECK_MS - 1)
    expect(server.of('expiry')).toHaveLength(1)
    await advance(1)
    await settle()
    expect(server.of('expiry')).toHaveLength(2)
    expect(h.result.current.expiries).toEqual({ kind: 'ready', list: [] })
    // the reload ends: the next read lists them, and the nearest expiry's chain is read
    server.expiries.NIFTY = EXPIRIES
    await advance(EXPIRY_EMPTY_RECHECK_MS)
    await settle()
    expect(server.of('expiry')).toHaveLength(3)
    expect(h.result.current.expiries).toEqual({ kind: 'ready', list: EXPIRIES })
    expect(shown(h.result.current).chain.expiry_date).toBe('02DEC26')
    // the empty layout stayed while the list was read again: no loading between
    expect(h.views.slice(from).map((v) => v.expiries.kind)).not.toContain('loading')
    await h.unmount()

    // hidden: the empty list waits; shown again, it is read at once
    jest.mocked(useScreenActive).mockReturnValue(false)
    const later = fakeServer()
    later.expiries.NIFTY = []
    const hidden = await setup({ server: later })
    await settle()
    await advance(120_000)
    expect(later.of('expiry')).toHaveLength(1)
    later.expiries.NIFTY = EXPIRIES
    jest.mocked(useScreenActive).mockReturnValue(true)
    await hidden.rerender({ target: NIFTY, expiry: null })
    await advance(0)
    await settle()
    expect(later.of('expiry')).toHaveLength(2)
    expect(shown(hidden.result.current).chain.expiry_date).toBe('02DEC26')
  })

  test('a list is read again after 15 minutes, the list and the chain staying on screen; hidden, it is read again when the screen shows', async () => {
    const h = await setup()
    await settle()
    const first = h.result.current.expiries
    const from = h.views.length
    await advance(EXPIRY_FRESH_MS - 1)
    expect(h.server.of('expiry')).toHaveLength(1)
    await advance(1)
    await settle()
    expect(h.server.of('expiry')).toHaveLength(2)
    // the same list: the same object, and neither the list nor the chain went back to loading
    expect(h.result.current.expiries).toBe(first)
    expect(kinds(h.views.slice(from))).toEqual(
      expect.not.arrayContaining([expect.stringContaining('loading')]),
    )

    // hidden: no read however stale the list gets; shown again, it is read at once
    jest.mocked(useScreenActive).mockReturnValue(false)
    await h.rerender({ target: NIFTY, expiry: null })
    await advance(2 * EXPIRY_FRESH_MS)
    expect(h.server.of('expiry')).toHaveLength(2)
    jest.mocked(useScreenActive).mockReturnValue(true)
    await h.rerender({ target: NIFTY, expiry: null })
    await advance(0)
    await settle()
    expect(h.server.of('expiry')).toHaveLength(3)
  })

  test('a failed read of a listed underlying keeps the list and the chain, and reads it again 15 minutes later', async () => {
    const failed = expectLog('info', /\[optionchain\] expiries refresh failed: Network$/)
    const h = await setup()
    await settle()
    const first = h.result.current.expiries
    h.server.expiries.NIFTY = new ApiError({ kind: 'Network', status: 0, endpoint: 'expiry' })
    await advance(EXPIRY_FRESH_MS)
    await settle()
    expect(h.server.of('expiry')).toHaveLength(2)
    expect(h.result.current.expiries).toBe(first)
    expect(shown(h.result.current).chain.expiry_date).toBe('02DEC26')
    expect(failed).toHaveLength(1)
    // the next read lists one more expiry, and that list then shows, the shown expiry kept
    h.server.expiries.NIFTY = ['02-DEC-26', '09-DEC-26', '16-DEC-26', '30-DEC-26']
    await advance(EXPIRY_FRESH_MS - 1)
    expect(h.server.of('expiry')).toHaveLength(2)
    await advance(1)
    await settle()
    expect(h.server.of('expiry')).toHaveLength(3)
    expect(h.result.current.expiries).toEqual({
      kind: 'ready',
      list: ['02-DEC-26', '09-DEC-26', '16-DEC-26', '30-DEC-26'],
    })
    expect(h.result.current.expiry).toBe('02-DEC-26')
    expect(shown(h.result.current).chain.expiry_date).toBe('02DEC26')
  })

  test("the market's open reads the list again, so a list read during the morning's reload is not kept for the session", async () => {
    jest.setSystemTime(BEFORE_OPEN)
    const server = fakeServer()
    // read during the reload: only some of the expiries
    server.expiries.NIFTY = ['30-DEC-26']
    const h = await setup({ server })
    await settle()
    expect(h.result.current.expiry).toBe('30-DEC-26')
    server.expiries.NIFTY = EXPIRIES
    // 09:15: NFO opens
    await advance(60_000)
    await advance(0)
    await settle()
    expect(server.of('expiry')).toHaveLength(2)
    expect(h.result.current.expiry).toBe('02-DEC-26')
    expect(shown(h.result.current).chain.expiry_date).toBe('02DEC26')
  })

  test('Try again with a list shown reads the list behind the chain, so an expiry the server dropped gives way to the next', async () => {
    const lines = expectLog('info', /\[optionchain\] chain refresh failed: Server$/)
    const h = await setup()
    await settle()
    // the server no longer has the shown expiry
    h.server.expiries.NIFTY = ['09-DEC-26', '30-DEC-26']
    h.server.o.gone = ['02DEC26']
    await advance(30_000)
    expect(shown(h.result.current).refreshFailedAt).toBe(NOW + 30_000)
    expect(lines).toHaveLength(1)
    const from = h.views.length
    await act(() => h.result.current.retry())
    await settle()
    expect(h.server.of('expiry')).toHaveLength(2)
    expect(h.result.current.expiries).toEqual({ kind: 'ready', list: ['09-DEC-26', '30-DEC-26'] })
    const s = shown(h.result.current)
    expect(s.chain.expiry_date).toBe('09DEC26')
    expect(s.refreshFailedAt).toBeNull()
    // the list stayed on screen while it was read again
    expect(h.views.slice(from).map((v) => v.expiries.kind)).not.toContain('loading')
  })
})

describe("the reads at the screen's pace (Milestone 3, task 8, from task 7's review)", () => {
  /** Tuesday 2026-12-01 15:39:00 IST, a minute before NFO closes (its timings end at 15:40). */
  const BEFORE_CLOSE = Date.UTC(2026, 11, 1, 10, 9)
  /** Wednesday 2026-12-02 09:14:00 IST, a minute before NFO opens. */
  const BEFORE_OPEN = Date.UTC(2026, 11, 2, 3, 44)
  const ltpOf = (v: OptionChainView) => shown(v).chain.chain[0]?.ce?.ltp

  test('a chain read out when the poll rate changes lands and shows: a rate change never costs a reply', async () => {
    const server = fakeServer()
    const h = await setup({ server })
    await settle()
    expect(h.chains()).toBe(1)
    const first = ltpOf(h.result.current)
    // the 30,000 ms poll's read is out when the feed drops to polling
    server.o.hold = true
    await advance(30_000)
    expect(h.chains()).toBe(2)
    await setFeed('polling')
    // one read out already: the poll registered again reads nothing more at once
    expect(h.chains()).toBe(2)
    expect(h.consumers()).toBe(1)
    server.o.hold = false
    server.held[0]?.()
    await settle()
    // the reply that was out is shown, as read when it landed
    expect(ltpOf(h.result.current)).not.toBe(first)
    expect(shown(h.result.current).at).toBe(NOW + 30_000)
    expect(server.of('optionchain')[1]?.signal?.aborted).toBe(false)
    // and the new rate runs from the change
    await advance(5_000)
    expect(h.chains()).toBe(3)
  })

  test('superseded reads are aborted: a chain of an expiry no longer shown, expiries of an underlying no longer shown, and every read when the screen goes', async () => {
    const server = fakeServer()
    server.o.hold = true
    const h = await setup({ server })
    await settle()
    const nearest = server.of('optionchain')[0]
    expect(nearest?.body.expiry_date).toBe('02DEC26')
    expect(nearest?.signal?.aborted).toBe(false)
    // another expiry: the read of the one before is aborted, the new one is not
    await h.rerender({ target: NIFTY, expiry: '09-DEC-26' })
    await settle()
    const next = server.of('optionchain')[1]
    expect(next?.body.expiry_date).toBe('09DEC26')
    expect(nearest?.signal?.aborted).toBe(true)
    expect(next?.signal?.aborted).toBe(false)
    // another underlying while its expiries are out: that read is aborted when it changes again
    server.o.holdExpiry = true
    await h.rerender({ target: RELIANCE, expiry: null })
    await settle()
    expect(next?.signal?.aborted).toBe(true)
    const reliance = server.of('expiry').at(-1)
    expect(reliance?.body.symbol).toBe('RELIANCE')
    expect(reliance?.signal?.aborted).toBe(false)
    await h.rerender({ target: CRUDEOIL, expiry: null })
    await settle()
    expect(reliance?.signal?.aborted).toBe(true)
    const crude = server.of('expiry').at(-1)
    expect(crude?.signal?.aborted).toBe(false)
    // the screen goes: what is out is aborted
    await h.unmount()
    expect(crude?.signal?.aborted).toBe(true)
    expect(server.of('expiry', 'optionchain').every((c) => c.signal !== undefined)).toBe(true)
  })

  test('a refresh that keeps failing logs its first failure and its recovery, never one line a poll', async () => {
    const failed = expectLog('info', /\[optionchain\] chain refresh failed: Network$/)
    const recovered = expectLog('info', /\[optionchain\] chain refresh recovered$/)
    const h = await setup({ feed: 'polling' })
    await settle()
    h.server.o.chainError = new ApiError({ kind: 'Network', status: 0, endpoint: 'optionchain' })
    // a minute of 5,000 ms polls, each failing
    await advance(60_000)
    expect(h.chains()).toBe(13)
    expect(shown(h.result.current).refreshFailedAt).toBe(NOW + 60_000)
    expect(failed).toHaveLength(1)
    expect(recovered).toHaveLength(0)
    h.server.o.chainError = null
    await advance(5_000)
    expect(shown(h.result.current).refreshFailedAt).toBeNull()
    expect(recovered).toHaveLength(1)
    // a new failure after the recovery is a new line
    h.server.o.chainError = new ApiError({ kind: 'Network', status: 0, endpoint: 'optionchain' })
    await advance(15_000)
    expect(failed).toHaveLength(2)
  })

  test('the poll registered again reads at once when the last good read is older than its interval: the screen shown again', async () => {
    const h = await setup()
    await settle()
    expect(h.chains()).toBe(1)
    // hidden for two minutes: no read
    jest.mocked(useScreenActive).mockReturnValue(false)
    await h.rerender({ target: NIFTY, expiry: null })
    await advance(120_000)
    expect(h.chains()).toBe(1)
    expect(h.consumers()).toBe(0)
    // shown again: read at once, not a full 30,000 ms later
    jest.mocked(useScreenActive).mockReturnValue(true)
    await h.rerender({ target: NIFTY, expiry: null })
    await settle()
    expect(h.chains()).toBe(2)
    expect(shown(h.result.current).at).toBe(NOW + 120_000)
    // then every 30,000 ms from that read
    await advance(30_000)
    expect(h.chains()).toBe(3)
    // shown again soon after a read: nothing at once
    jest.mocked(useScreenActive).mockReturnValue(false)
    await h.rerender({ target: NIFTY, expiry: null })
    await advance(10_000)
    jest.mocked(useScreenActive).mockReturnValue(true)
    await h.rerender({ target: NIFTY, expiry: null })
    await settle()
    expect(h.chains()).toBe(3)
  })

  test("the poll registered again reads at once when the last good read is older than its interval: the market's 09:15 open", async () => {
    jest.setSystemTime(BEFORE_OPEN)
    const h = await setup()
    await settle()
    // NFO closed at 09:14: read once, no poll
    expect(h.chains()).toBe(1)
    expect(h.consumers()).toBe(0)
    // 09:15: the minute's recheck finds NFO open; the read of 09:14 is a minute old
    await advance(60_000)
    await settle()
    expect(h.consumers()).toBe(1)
    const atOpen = h.server.of('optionchain').length
    expect(atOpen).toBeGreaterThanOrEqual(2)
    expect(shown(h.result.current).at).toBe(BEFORE_OPEN + 60_000)
    // then the live rate
    await advance(30_000)
    expect(h.chains()).toBe(atOpen + 1)
  })

  test('the poll stops when the market closes while the screen is open (its minute recheck), and when the screen is hidden', async () => {
    jest.setSystemTime(BEFORE_CLOSE)
    const h = await setup()
    await settle()
    expect(h.consumers()).toBe(1)
    await advance(30_000)
    expect(h.chains()).toBe(2)
    // 15:40:00 IST: the recheck finds NFO closed, and the poll stops
    await advance(30_000)
    await settle()
    expect(h.consumers()).toBe(0)
    const closed = h.chains()
    await advance(300_000)
    expect(h.chains()).toBe(closed)
    // the rows stay as last read
    expect(h.result.current.chain.kind).toBe('ready')
    await h.unmount()

    // hidden while open: the poll stops until it shows again
    jest.setSystemTime(NOW)
    const v = await setup()
    await settle()
    expect(v.consumers()).toBe(1)
    jest.mocked(useScreenActive).mockReturnValue(false)
    await v.rerender({ target: NIFTY, expiry: null })
    expect(v.consumers()).toBe(0)
    await advance(120_000)
    expect(v.chains()).toBe(1)
  })

  test('a re-read during the morning rebuild that lists no expiries, or none of the expiry shown while it is still to come, keeps the list and the chain; it is read again 30,000 ms later, and a good list then shows', async () => {
    const h = await setup()
    await settle()
    const first = h.result.current.expiries
    const from = h.views.length
    // the rebuild: an empty list at the 15 minutes' re-read
    h.server.expiries.NIFTY = []
    await advance(EXPIRY_FRESH_MS)
    await settle()
    expect(h.server.of('expiry')).toHaveLength(2)
    expect(h.result.current.expiries).toBe(first)
    expect(h.result.current.expiry).toBe('02-DEC-26')
    expect(shown(h.result.current).chain.expiry_date).toBe('02DEC26')
    // ... then some only, without the expiry shown, which is still to come
    h.server.expiries.NIFTY = ['30-DEC-26']
    await advance(EXPIRY_EMPTY_RECHECK_MS)
    await settle()
    expect(h.server.of('expiry')).toHaveLength(3)
    expect(h.result.current.expiries).toBe(first)
    expect(h.result.current.expiry).toBe('02-DEC-26')
    // neither the list nor the chain left the screen meanwhile
    expect(h.views.slice(from).map((v) => `${v.expiries.kind}/${v.chain.kind}`)).not.toContain(
      'loading/loading',
    )
    expect(h.views.slice(from).every((v) => v.expiry === '02-DEC-26')).toBe(true)
    // the rebuild done: the whole list again, read 30,000 ms later, shows
    h.server.expiries.NIFTY = ['02-DEC-26', '09-DEC-26', '16-DEC-26']
    await advance(EXPIRY_EMPTY_RECHECK_MS)
    await settle()
    expect(h.server.of('expiry')).toHaveLength(4)
    expect(h.result.current.expiries).toEqual({
      kind: 'ready',
      list: ['02-DEC-26', '09-DEC-26', '16-DEC-26'],
    })
    // then the 15 minutes again
    await advance(EXPIRY_FRESH_MS - 1)
    expect(h.server.of('expiry')).toHaveLength(4)
    await advance(1)
    expect(h.server.of('expiry')).toHaveLength(5)
  })
})

// A re-read of the expiries never blanks a good list, and never moves the screen off an expiry the
// server dropped while it is still to come: only a list without it after its cut-off (the server's
// day change) replaces the list, or the trader's own Try again (task 8b, from task 8's review).
describe('a re-read never replaces a good list with an empty one, nor before the shown expiry ends (task 8b)', () => {
  test("after the shown expiry's cut-off, a re-read that lists nothing keeps the list and the chain; read again 30,000 ms later, a list without it then shows", async () => {
    jest.setSystemTime(EVENING)
    const server = fakeServer()
    server.expiries.NIFTY = ['01-DEC-26', '09-DEC-26']
    const h = await setup({ server })
    await settle()
    expect(h.result.current.expiry).toBe('01-DEC-26')
    const first = h.result.current.expiries
    const from = h.views.length
    // 18:15 IST, 01 Dec's 15:30 cut-off long past: the server lists nothing for a moment
    server.expiries.NIFTY = []
    await advance(EXPIRY_FRESH_MS)
    await settle()
    expect(server.of('expiry')).toHaveLength(2)
    expect(h.result.current.expiries).toBe(first)
    expect(h.result.current.expiry).toBe('01-DEC-26')
    expect(shown(h.result.current).chain.expiry_date).toBe('01DEC26')
    expect(h.views.slice(from).map((v) => v.expiries.kind)).not.toContain('loading')
    expect(
      h.views.slice(from).some((v) => v.expiries.kind === 'ready' && v.expiries.list.length === 0),
    ).toBe(false)
    // 30,000 ms later: the list without the expiry gone shows, and its nearest expiry
    server.expiries.NIFTY = ['09-DEC-26']
    await advance(EXPIRY_EMPTY_RECHECK_MS)
    await settle()
    expect(server.of('expiry')).toHaveLength(3)
    expect(h.result.current.expiries).toEqual({ kind: 'ready', list: ['09-DEC-26'] })
    expect(h.result.current.expiry).toBe('09-DEC-26')
  })

  test('a re-read without the shown expiry while it is still to come keeps the list while its chain still reads; once its cut-off passes, the list without it shows', async () => {
    const h = await setup()
    await settle()
    expect(h.result.current.expiry).toBe('02-DEC-26')
    const first = h.result.current.expiries
    // the server's rebuild: the list leaves the shown expiry out, and its chain still reads
    h.server.expiries.NIFTY = ['09-DEC-26', '30-DEC-26']
    await advance(EXPIRY_FRESH_MS)
    await settle()
    expect(h.server.of('expiry')).toHaveLength(2)
    expect(h.result.current.expiries).toBe(first)
    expect(h.result.current.expiry).toBe('02-DEC-26')
    // read again 30,000 ms later: still kept
    await advance(EXPIRY_EMPTY_RECHECK_MS)
    await settle()
    expect(h.server.of('expiry')).toHaveLength(3)
    expect(h.result.current.expiries).toBe(first)
    // 02 Dec 15:31 IST, a minute past its cut-off: the next re-read's list shows
    jest.setSystemTime(Date.UTC(2026, 11, 2, 10, 1))
    await advance(EXPIRY_EMPTY_RECHECK_MS)
    await settle()
    expect(h.result.current.expiries).toEqual({ kind: 'ready', list: ['09-DEC-26', '30-DEC-26'] })
    expect(h.result.current.expiry).toBe('09-DEC-26')
  })

  // A kept expiry whose chain keeps failing would poll and say 'Couldn't refresh' for days: after
  // 3 failed reads in a row of an expiry the latest list no longer has, the nearest listed one
  // shows (final review (k)).
  test('a dropped expiry still to come whose chain fails 3 reads in a row gives way to the nearest listed one', async () => {
    expectLog('info', /\[optionchain\] chain refresh failed: Server$/)
    const h = await setup()
    await settle()
    const first = h.result.current.expiries
    h.server.expiries.NIFTY = ['09-DEC-26', '30-DEC-26']
    await advance(EXPIRY_FRESH_MS)
    await settle()
    expect(h.result.current.expiries).toBe(first)
    // its chain stops reading: two failures keep it
    h.server.o.gone = ['02DEC26']
    await advance(30_000)
    await advance(30_000)
    await settle()
    expect(shown(h.result.current).refreshFailedAt).not.toBeNull()
    expect(h.result.current.expiry).toBe('02-DEC-26')
    // the third in a row lets it go: the latest list, and its nearest expiry
    await advance(30_000)
    await settle()
    expect(h.result.current.expiries).toEqual({ kind: 'ready', list: ['09-DEC-26', '30-DEC-26'] })
    expect(h.result.current.expiry).toBe('09-DEC-26')
  })

  test('Try again with a list shown keeps it when the re-read lists nothing', async () => {
    const h = await setup()
    await settle()
    const first = h.result.current.expiries
    h.server.expiries.NIFTY = []
    await act(() => h.result.current.retry())
    await settle()
    expect(h.server.of('expiry')).toHaveLength(2)
    expect(h.result.current.expiries).toBe(first)
    expect(h.result.current.expiry).toBe('02-DEC-26')
  })
})
