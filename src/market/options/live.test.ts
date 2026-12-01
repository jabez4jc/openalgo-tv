// openalgo-mobile 77b8a83 src/market/options/live.test.ts, partial (Milestone 3, task 7): the TV
// merges a leg's tick and finds the underlying's quote as the phone does, and reprices nothing (no
// Black-76 on the TV, design 5.4). Kept: the constants' case without the throttle, the three
// underlyingOf cases unchanged, and the tick case through mergeRow.
import type { Quote } from '~/core/realtime/protocol'
import { chainReply } from '../../../test/helpers/chains'
import {
  CHAIN_REFRESH_LIVE_MS,
  DEFAULT_STRIKE_COUNT,
  mergeLeg,
  mergeRow,
  STRIKE_COUNTS,
  underlyingOf,
} from './live'
import { type OptionChain, OptionChainSchema } from './schemas'

const chainOf = (spec: Parameters<typeof chainReply>[0] = {}): OptionChain =>
  OptionChainSchema.parse(chainReply(spec))

/** A depth tick as the store holds it. */
const tick = (ltp: number, bid: number, ask: number, extra: Partial<Quote> = {}): Quote => ({
  ltp,
  depth: {
    buy: [{ price: bid, quantity: 150 }],
    sell: [{ price: ask, quantity: 225 }],
    levels: 1,
  },
  ts: 1,
  dir: 0,
  source: 'ws',
  ...extra,
})

const NOW = Date.UTC(2026, 10, 30, 5, 0) // Mon 30 Nov 2026, 10:30 IST
beforeEach(() => jest.spyOn(Date, 'now').mockReturnValue(NOW))
afterEach(() => jest.restoreAllMocks())

test('the strike counts, the refresh and the throttle are the web page’s', () => {
  expect(STRIKE_COUNTS).toEqual([5, 10, 15, 20, 25])
  expect(DEFAULT_STRIKE_COUNT).toBe(10)
  expect(CHAIN_REFRESH_LIVE_MS).toBe(30_000)
})

describe('underlyingOf', () => {
  test('underlyingOf without underlying_symbol: NIFTY → NSE_INDEX, SENSEX → BSE_INDEX, RELIANCE → NSE, CRUDEOIL → its near FUT', () => {
    const old = chainOf({ old: true })
    expect(underlyingOf('NIFTY', 'NFO', old, [])).toEqual({
      symbol: 'NIFTY',
      exchange: 'NSE_INDEX',
    })
    expect(underlyingOf('NIFTYNXT50', 'NFO', old, [])).toEqual({
      symbol: 'NIFTYNXT50',
      exchange: 'NSE_INDEX',
    })
    expect(underlyingOf('SENSEX', 'BFO', old, [])).toEqual({
      symbol: 'SENSEX',
      exchange: 'BSE_INDEX',
    })
    expect(underlyingOf('RELIANCE', 'NFO', old, [])).toEqual({
      symbol: 'RELIANCE',
      exchange: 'NSE',
    })
    expect(underlyingOf('RELIANCE', 'BFO', old, [])).toEqual({
      symbol: 'RELIANCE',
      exchange: 'BSE',
    })
    expect(underlyingOf('CRUDEOIL', 'MCX', old, ['19-DEC-26', '19-JAN-27'])).toEqual({
      symbol: 'CRUDEOIL19DEC26FUT',
      exchange: 'MCX',
    })
    expect(underlyingOf('USDINR', 'CDS', old, ['29-DEC-26'])).toEqual({
      symbol: 'USDINR29DEC26FUT',
      exchange: 'CDS',
    })
  })

  test('a future the futures list does not name, and a CRYPTO chain, hold no underlying', () => {
    const old = chainOf({ old: true })
    expect(underlyingOf('CRUDEOIL', 'MCX', old, [])).toBeNull()
    // the chain poll's underlying_ltp is the price there
    expect(underlyingOf('BTC', 'CRYPTO', old, [])).toBeNull()
  })

  test("the server's quote identity wins (2.0.2.0+)", () => {
    const fresh = chainOf({ underlying: 'CRUDEOIL', underlyingExchange: 'MCX' })
    const named = { ...fresh, underlying_symbol: 'CRUDEOIL19DEC26FUT' }
    expect(underlyingOf('CRUDEOIL', 'MCX', named, [])).toEqual({
      symbol: 'CRUDEOIL19DEC26FUT',
      exchange: 'MCX',
    })
    expect(underlyingOf('NIFTY', 'NFO', chainOf(), [])).toEqual({
      symbol: 'NIFTY',
      exchange: 'NSE_INDEX',
    })
  })
})

describe('mergeRow', () => {
  test('a tick replaces the LTP and the top of the book, rounded to the tick', () => {
    const c = chainOf()
    const row = c.chain[10]
    const leg = row?.ce
    if (!row || !leg || !row.pe) throw new Error('no ATM pair')
    const quotes = new Map([[`NFO:${leg.symbol}`, tick(120.523, 120.47, 120.61)]])
    const merged = mergeRow(row, (k) => quotes.get(k), 'NFO')
    expect(merged.ce).toMatchObject({
      ltp: 120.5,
      bid: 120.45,
      ask: 120.6,
      bid_qty: 150,
      ask_qty: 225,
    })
    // the put has no tick: the chain's leg as it is
    expect(merged.pe).toBe(row.pe)
    expect(merged.strike).toBe(row.strike)
    // a quote without depth takes its own bid and ask; one without either keeps the chain's
    const top = mergeLeg(leg, { ltp: 99, bid: 98.9, ask: 99.2, ts: 1, dir: 0, source: 'ws' })
    expect(top).toMatchObject({ ltp: 99, bid: 98.9, ask: 99.2, bid_qty: leg.bid_qty })
    expect(mergeLeg(leg, undefined)).toBe(leg)
  })
})
