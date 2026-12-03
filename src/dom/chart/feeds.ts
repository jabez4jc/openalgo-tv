// The chart's data (design 7.9.1, 7.9.2): openalgo-charts' own OpenAlgo history feed, unchanged,
// over the bridge, behind the web's warm-load cache: OpenAlgo web's /trading gives its data owner
// exactly that (terminal.ts:8004-8015), a feed with no live bars (openalgo-rest.ts:191-194), and
// builds the live candles itself from its one socket (liveCandles.ts, liveSocket.ts). History and
// search go through the bridged fetch to native's two allowlisted routes. The page sends the
// placeholder key and a URL that resolves nowhere, so it never holds a sign-in or the server
// address.
import { type BarCache, OpenAlgoDataFeed, withBarCache } from 'openalgo-charts'
import { DOM_ORIGIN, NATIVE_KEY } from '~/dom/bridge/protocol'
import type { DomClient } from '~/dom/web/client'
import { createBridgedFetch } from '~/dom/web/fetch'
import { PANE_MAX_BARS } from './gridOptions'

/** The web terminal's warm-load cache (terminal.ts withBarCache, 10 minutes). */
const BAR_CACHE_TTL_MS = 600_000
/**
 * The shared cache, sized to the TV (final review, finding 3), not the web terminal's defaults (24
 * series, 250,000 bars): a few series past the grid's four panes (the pane cap, TV_MAX_PANES,
 * design 6.3), and four panes' worth of bars. A series larger than that is not kept at all.
 */
export const BAR_CACHE_SIZE = { max: 8, maxBars: 4 * PANE_MAX_BARS } as const

// frontend/src/lib/trading/openInterest.ts (c8b2896): open interest by segment. Another exchange
// (CRYPTO) is unknown, and the library keeps whatever finite column the server sends.
const DERIVATIVE_SEGMENTS: ReadonlySet<string> = new Set([
  'NFO',
  'BFO',
  'CDS',
  'BCD',
  'MCX',
  'NCO',
  'NCDEX',
])
const CASH_SEGMENTS: ReadonlySet<string> = new Set([
  'NSE',
  'BSE',
  'NSE_INDEX',
  'BSE_INDEX',
  'MCX_INDEX',
  'GLOBAL_INDEX',
])

function hasOpenInterest(r: { exchange: string }): boolean | undefined {
  if (DERIVATIVE_SEGMENTS.has(r.exchange)) return true
  return CASH_SEGMENTS.has(r.exchange) ? false : undefined
}

export function createChartFeeds(client: DomClient): { cached: BarCache } {
  const history = new OpenAlgoDataFeed({
    // Exactly DOM_ORIGIN: the library appends /api/v1/history and /api/v1/search, which native's
    // router matches exactly.
    baseUrl: DOM_ORIGIN,
    apiKey: NATIVE_KEY,
    fetchImpl: createBridgedFetch(client),
    hasOpenInterest,
  })
  return { cached: withBarCache(history, { ttlMs: BAR_CACHE_TTL_MS, ...BAR_CACHE_SIZE }) }
}
