// The option chain's reads (TV design 5.4; Milestone 3, task 7): the underlying's expiries, then the
// shown expiry's chain with the server's Greeks, polled every 30,000 ms while the feed is live and
// at the polling rate otherwise, never while the options exchange is closed or the screen is
// hidden. Every case pins the clock: no result depends on the hour CI runs at.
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
import { type OptionChainView, READ_FAILED, useOptionChain } from './useOptionChain'

jest.mock('~/core/realtime/useScreenActive', () => ({ useScreenActive: jest.fn(() => true) }))

/** Tuesday 2026-12-01 10:42:13 IST, NSE open (the plan's clock). */
const NOW = Date.UTC(2026, 11, 1, 5, 12, 13)
/** Tuesday 2026-12-01 18:00 IST: NFO closed, MCX open. */
const EVENING = Date.UTC(2026, 11, 1, 12, 30)

const HOME = 'http://192.168.1.20:5000'
const TUNNEL = 'https://algo.example.com'
const NIFTY: ChainTarget = { optionsExchange: 'NFO', underlying: 'NIFTY' }
const CRUDEOIL: ChainTarget = { optionsExchange: 'MCX', underlying: 'CRUDEOIL' }
const RELIANCE: ChainTarget = { optionsExchange: 'NFO', underlying: 'RELIANCE' }
const EXPIRIES = ['02-DEC-26', '09-DEC-26', '30-DEC-26']

type Call = { id: string; body: Record<string, unknown> }

/**
 * The server behind the API: `/expiry` per underlying (an Error is thrown), `/optionchain` with
 * the server's Greeks and an LTP bump per call so two replies tell apart, and the calendar routes
 * useMarketOpen reads (no rows: the server's default hours). With `hold`, each chain reply waits
 * for the test to release it.
 */
function fakeServer() {
  const calls: Call[] = []
  const expiries: Record<string, string[] | Error> = {
    NIFTY: EXPIRIES,
    CRUDEOIL: ['16-DEC-26', '18-JAN-27'],
    RELIANCE: EXPIRIES,
  }
  const o = { hold: false, chainError: null as unknown }
  const held: (() => void)[] = []
  let chainCalls = 0
  const api = {
    async call<T>(id: string, body: Record<string, unknown>, schema: z.ZodType<T>): Promise<T> {
      calls.push({ id, body })
      switch (id) {
        case 'intervals':
          return schema.parse({ status: 'success', data: { minutes: ['1m'] } })
        case 'market/holidays':
        case 'market/timings':
          return schema.parse({ status: 'success', data: [] })
        case 'expiry': {
          const list = expiries[String(body.symbol)] ?? []
          if (list instanceof Error) throw list
          return schema.parse({ status: 'success', data: list })
        }
        case 'optionchain': {
          const bump = chainCalls++
          if (o.hold) await new Promise<void>((release) => held.push(release))
          if (o.chainError) throw o.chainError
          const expiry = String(body.expiry_date)
          return schema.parse(
            chainReply({ underlying: String(body.underlying), expiry, bump, greeks: true }),
          )
        }
      }
      throw new Error(`unexpected call ${id}`)
    },
  }
  const of = (...ids: string[]) => calls.filter((c) => ids.includes(c.id))
  return { api, expiries, o, held, of }
}

type Props = { target: ChainTarget; expiry: string | null }

async function setup(
  o: {
    target?: ChainTarget
    expiry?: string | null
    origin?: string
    feed?: FeedState
    server?: ReturnType<typeof fakeServer>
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
      const v = useOptionChain(p.target, p.expiry)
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

test("reads the expiries, then the nearest expiry's chain with with_greeks true and strike_count 10; the ATM call's IV, delta, gamma, theta and vega are the reply's", async () => {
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
        strike_count: 10,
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

  const mcx = await setup({ target: CRUDEOIL })
  await settle()
  expect(mcx.server.of('expiry', 'optionchain').map((c) => c.body)).toEqual([
    { symbol: 'CRUDEOIL', exchange: 'MCX', instrumenttype: 'options' },
    {
      underlying: 'CRUDEOIL',
      exchange: 'MCX',
      expiry_date: '16DEC26',
      strike_count: 10,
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
