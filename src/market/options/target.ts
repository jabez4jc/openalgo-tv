// Which option chain a symbol opens on the TV (TV design 5.4, "Where it opens" and "The underlying
// picker"; Milestone 3, task 7): the active pane's underlying, else NIFTY on NFO, and the watchlist
// rows the underlying picker offers. The TV has no symbol master to name a contract's underlying,
// so a future or an option is read by its symbol (`derivativeOf`), and an NSE stock opens its chain
// whether or not it has options: the expiry read says so ("No option expiries for ...").
//
// From openalgo-mobile 77b8a83: INDEX_OPTION_UNDERLYINGS (src/market/optionChain.ts), UNDERLYING,
// ChainTarget and DEFAULT_TARGET (src/features/optionchain/model.ts), word for word. chainTargetOf
// stands for the phone's optionChainTarget and its model's targetOf; pickerTargets is the TV's.
import type { WatchItem } from '~/core/watchlists/contract'
import { derivativeOf, futureOf } from '~/market/instruments/derivative'
import { expiryInstantMs, optionsExchangeOf } from './expiry'

/** The indices with listed options, by their index exchange. */
export const INDEX_OPTION_UNDERLYINGS = {
  NSE_INDEX: ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'NIFTYNXT50'],
  BSE_INDEX: ['SENSEX', 'BANKEX', 'SENSEX50'],
} as const satisfies Record<string, readonly string[]>

type IndexExchange = keyof typeof INDEX_OPTION_UNDERLYINGS

const listed = (ex: IndexExchange, sym: string): boolean =>
  (INDEX_OPTION_UNDERLYINGS[ex] as readonly string[]).includes(sym)

/** An underlying as the server spells one: upper case, digits, & and - (M&M, BAJAJ-AUTO). */
export const UNDERLYING = /^[A-Z0-9&-]{1,40}$/

/** The chain a screen shows: the options exchange and the underlying, as /optionchain takes it. */
export type ChainTarget = { optionsExchange: string; underlying: string }

/** What the screen opens on when no link names a chain. */
export const DEFAULT_TARGET: ChainTarget = { optionsExchange: 'NFO', underlying: 'NIFTY' }

/**
 * The underlying whose chain `exchange:symbol` opens, as the phone's optionChainTarget picks it:
 * a listed index on its index exchange, an NSE stock, an NFO contract's underlying (an index or a
 * stock), a BFO contract's only when it is a listed BSE index, and an MCX, CDS or CRYPTO
 * contract's on its own exchange. Null for anything else (a BSE stock, an unlisted index, a spot
 * CRYPTO pair).
 */
function underlyingFor(exchange: string, symbol: string): string | null {
  switch (exchange) {
    case 'NSE_INDEX':
    case 'BSE_INDEX':
      return listed(exchange, symbol) ? symbol : null
    case 'NSE':
      return symbol
    case 'NFO':
    case 'MCX':
    case 'CDS':
    case 'CRYPTO':
      return derivativeOf(symbol)?.underlying ?? null
    case 'BFO': {
      const underlying = derivativeOf(symbol)?.underlying
      return underlying !== undefined && listed('BSE_INDEX', underlying) ? underlying : null
    }
    default:
      return null
  }
}

/**
 * The chain an instrument opens: its underlying on the options exchange (`NSE_INDEX:NIFTY` and
 * `NFO:NIFTY02DEC2626000CE` both open NIFTY on NFO). Null when it has none, or when the underlying
 * is not one `UNDERLYING` accepts.
 */
export function chainTargetOf(exchange: string, symbol: string): ChainTarget | null {
  const ex = exchange.toUpperCase()
  const underlying = underlyingFor(ex, symbol)
  return underlying !== null && UNDERLYING.test(underlying)
    ? { optionsExchange: optionsExchangeOf(ex), underlying }
    : null
}

/** The chains a list's symbols open, each once, in the list's order. */
export function pickerTargets(items: readonly WatchItem[]): ChainTarget[] {
  const seen = new Set<string>()
  const out: ChainTarget[] = []
  for (const item of items) {
    const t = chainTargetOf(item.exchange, item.symbol)
    if (t === null) continue
    const key = `${t.optionsExchange}:${t.underlying}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(t)
  }
  return out
}

/**
 * What the TV shows in place of an NFO or BFO future whose expiry day has closed (contributor, 10 Dec
 * 2026: "swap expired futures for the index automatically"): a listed index's future is the index
 * on its index exchange, an NFO stock future the NSE stock. Null for anything else: a future not
 * yet expired, an option, a BFO future on no listed index, and MCX and CDS futures, which have no
 * index to show.
 */
export function spotOfExpiredFuture(
  exchange: string,
  symbol: string,
  now: number = Date.now(),
): { exchange: string; symbol: string } | null {
  const ex = exchange.toUpperCase()
  if (ex !== 'NFO' && ex !== 'BFO') return null
  const future = futureOf(symbol)
  if (future === null) return null
  const closes = expiryInstantMs(future.expiry, ex)
  if (closes === null || now <= closes) return null
  const { underlying } = future
  if (ex === 'BFO') {
    return listed('BSE_INDEX', underlying) ? { exchange: 'BSE_INDEX', symbol: underlying } : null
  }
  return listed('NSE_INDEX', underlying)
    ? { exchange: 'NSE_INDEX', symbol: underlying }
    : { exchange: 'NSE', symbol: underlying }
}
