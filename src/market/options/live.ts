// The native Option Chain's live layer (design 7.8, 17.4): the polled chain with the feed's ticks
// merged in, a port of the web's useOptionChainLive.ts:31-171 (mergeOptionChainMarketData). The
// screen merges one row at a time (`mergeRow`) so a tick re-renders its row alone.
//
// OpenAlgo TV (Milestone 3, task 7): openalgo-mobile 77b8a83's, partial. The TV shows the server's
// Greeks and reprices nothing (TV design 5.4: the web's engine is not in the phone's git), so the
// repricing (`livePricing`, `priceRow`, `liveChain`, `chainExpiryTs`, `FORWARD_THROTTLE_MS`,
// `ChainPricing`, `LiveOptions`) and the `@/lib/optionGreeks` import are left out. The rest is the
// phone's, word for word.
import type { Quote } from '~/core/realtime/protocol'
import { toDdmmmyy } from './expiry'
import type { ChainLeg, ChainRow, OptionChain } from './schemas'

/** OptionChain.tsx:50-56. */
export const STRIKE_COUNTS = [5, 10, 15, 20, 25] as const
export type StrikeCount = (typeof STRIKE_COUNTS)[number]
export const DEFAULT_STRIKE_COUNT: StrikeCount = 10
/** OI and volume come from the poll: with the live feed, this often (OptionChain.tsx:614). */
export const CHAIN_REFRESH_LIVE_MS = 30_000

/** The quote of a store key (`EX:SYM`); undefined when the feed carries none. */
export type QuoteOf = (key: string) => Quote | undefined

/**
 * roundToTickSize (useOptionChainLive.ts:10-18): broker ticks are not always on the tick grid.
 * The web's own arithmetic, toFixed(2) included, so both chains agree to the paisa.
 */
function roundToTick(price: number | undefined, tick: number): number | undefined {
  if (price === undefined) return undefined
  if (!tick || tick <= 0) return price
  return Number((Math.round(price / tick) * tick).toFixed(2))
}

/**
 * A leg with its tick merged in (useOptionChainLive.ts:127-144): the LTP, and the top of the book
 * from depth level 0, else the quote's own bid and ask, each on the leg's tick; the chain's values
 * where the tick has none.
 */
export function mergeLeg(leg: ChainLeg, q: Quote | undefined): ChainLeg {
  if (!q) return leg
  const buy = q.depth?.buy[0]
  const sell = q.depth?.sell[0]
  const ltp = roundToTick(q.ltp, leg.tick_size)
  const { ltpMissing: _missing, ...priced } = leg
  return {
    ...(ltp === undefined ? leg : priced),
    ltp: ltp ?? leg.ltp,
    bid: roundToTick(buy?.price ?? q.bid, leg.tick_size) ?? leg.bid,
    ask: roundToTick(sell?.price ?? q.ask, leg.tick_size) ?? leg.ask,
    bid_qty: buy?.quantity ?? leg.bid_qty,
    ask_qty: sell?.quantity ?? leg.ask_qty,
  }
}

const legKey = (optionsExchange: string, leg: ChainLeg) => `${optionsExchange}:${leg.symbol}`

export function mergeRow(row: ChainRow, quote: QuoteOf, optionsExchange: string): ChainRow {
  return {
    ...row,
    ce: row.ce ? mergeLeg(row.ce, quote(legKey(optionsExchange, row.ce))) : null,
    pe: row.pe ? mergeLeg(row.pe, quote(legKey(optionsExchange, row.pe))) : null,
  }
}

/** iv_chart_service.py:41-53: the index underlyings quoted on their index exchange. */
const NSE_INDEX_SYMBOLS: ReadonlySet<string> = new Set([
  'NIFTY',
  'BANKNIFTY',
  'FINNIFTY',
  'MIDCPNIFTY',
  'NIFTYNXT50',
  'NIFTYIT',
  'NIFTYPHARMA',
  'NIFTYBANK',
])
const BSE_INDEX_SYMBOLS: ReadonlySet<string> = new Set(['SENSEX', 'BANKEX', 'SENSEX50'])
/** option_symbol_service.py NO_SPOT_EXCHANGES: the underlying is quoted as its near future. */
const NO_SPOT_EXCHANGES: ReadonlySet<string> = new Set(['MCX', 'CDS', 'BCD', 'NCDEX', 'NCO'])
const CRYPTO_EXCHANGES: ReadonlySet<string> = new Set(['CRYPTO'])

/**
 * The quote the feed holds for a chain's underlying: the server's own identity when it names one
 * (2.0.2.0+); else as iv_chart_service.py:84-97 _get_quote_exchange derives it (an index on its
 * index exchange, a stock on NSE or BSE), and on MCX and CDS the near future from the `/expiry`
 * futures list (resolve_underlying_quote). CRYPTO has none: the chain poll's underlying_ltp is
 * the price there.
 */
export function underlyingOf(
  underlying: string,
  optionsExchange: string,
  c: OptionChain,
  futures: readonly string[],
): { symbol: string; exchange: string } | null {
  if (c.underlying_symbol && c.underlying_exchange) {
    return { symbol: c.underlying_symbol, exchange: c.underlying_exchange }
  }
  const ex = optionsExchange.toUpperCase()
  if (CRYPTO_EXCHANGES.has(ex)) return null
  if (NO_SPOT_EXCHANGES.has(ex)) {
    const code = futures[0] === undefined ? null : toDdmmmyy(futures[0])
    return code === null ? null : { symbol: `${underlying}${code}FUT`, exchange: ex }
  }
  if (NSE_INDEX_SYMBOLS.has(underlying)) return { symbol: underlying, exchange: 'NSE_INDEX' }
  if (BSE_INDEX_SYMBOLS.has(underlying)) return { symbol: underlying, exchange: 'BSE_INDEX' }
  if (ex === 'NFO') return { symbol: underlying, exchange: 'NSE' }
  if (ex === 'BFO') return { symbol: underlying, exchange: 'BSE' }
  return { symbol: underlying, exchange: ex }
}

/** Whether the underlying's quote needs the futures list (`underlyingOf` on MCX or CDS). */
export const needsFutures = (c: OptionChain, optionsExchange: string): boolean =>
  !(c.underlying_symbol && c.underlying_exchange) &&
  NO_SPOT_EXCHANGES.has(optionsExchange.toUpperCase())
