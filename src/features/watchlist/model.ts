// The watchlist's numbers (Milestone 3, task 4; TV design 5.2): a tile's four lines and its range
// mark from a quote, and the rows of three. Pure: the screen and its tiles call these, and a test
// spies on tileModel to see which tiles render.
import { type Quote, quoteKey } from '~/core/realtime/protocol'
import type { WatchItem } from '~/core/watchlists/contract'
import { derivativeOf } from '~/market/instruments/derivative'
import { fmtPct, fmtPrice, fmtSigned, signOf } from '~/ui/format'

/** Tiles in a row (design 5.2: 3 columns; 4 if the TV check shows 4 read well from 3 m). */
export const TILE_COLUMNS = 3
/** Rows of tiles on screen at once. */
export const TILE_ROWS_SHOWN = 3
/** The watchlist's keep-awake tag (design 5.3.1): its own, so the chart's release never lets go. */
export const WATCHLIST_KEEP_AWAKE_TAG = 'openalgo-tv-watchlist'
/** How long the focus rests on a tab before its list shows (and, in Task 6, on a tile for depth). */
export const DEPTH_REST_MS = 300

/** What a tile shows. `dir` is the day's direction, for the change's colour and the tile's edge. */
export type TileModel = {
  name: string
  detail: string
  price: string
  change: string
  dir: 1 | -1 | 0
  mark: number | null
}

/** An item's key, as the tick store and the tiles know it: `EXCHANGE:SYMBOL`. */
export const itemKey = (i: WatchItem): string => quoteKey(i.exchange, i.symbol)

/** The items with each `EXCHANGE:SYMBOL` once, the first time (design 5.2). */
export function distinctItems(items: readonly WatchItem[]): WatchItem[] {
  const seen = new Set<string>()
  return items.filter((i) => {
    const k = itemKey(i)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

/** The items in rows of `columns`, in order; the last row holds what is left. */
export function tileRows(items: readonly WatchItem[], columns: number): WatchItem[][] {
  const rows: WatchItem[][] = []
  for (let i = 0; i < items.length; i += columns) rows.push(items.slice(i, i + columns))
  return rows
}

const usable = (n: number | undefined): n is number => n !== undefined && Number.isFinite(n)

/**
 * Where the price sits on the day's low-to-high bar, 0 to 1 (a tick outside the range the snapshot
 * gave stays on the bar); null without a range (high not above low) or a price.
 */
export function rangeMark(low?: number, high?: number, ltp?: number): number | null {
  if (!usable(low) || !usable(high) || !usable(ltp) || high <= low) return null
  return Math.min(1, Math.max(0, (ltp - low) / (high - low)))
}

/**
 * How a symbol is named on the tile and over the depth panel: the name (a derivative's underlying,
 * so no two contracts look the same) and its detail (the contract, `26000 CE 2 Dec`, else the
 * exchange). `now` dates the expiry.
 */
export function nameOf(item: WatchItem, now: number): { name: string; detail: string } {
  const d = derivativeOf(item.symbol, now)
  return d === null
    ? { name: item.symbol, detail: item.exchange }
    : { name: d.underlying, detail: d.contract }
}

/**
 * The day's change with its percentage (`+14.10 (+1.11%)`, or `--` without a previous close) and
 * its direction: a tile's, and the depth panel's under its header (task 6b).
 */
export function dayChange(q: Quote | undefined): { change: string; dir: 1 | -1 | 0 } {
  const change = q?.change
  const pct = q?.changePct
  const moved = usable(change) && usable(pct)
  return {
    change: moved ? `${fmtSigned(change)} (${fmtPct(pct)})` : '--',
    dir: moved ? signOf(change) : 0,
  }
}

/**
 * A tile's lines: the name and its detail (nameOf), the price, and the change with its percentage
 * (dayChange). `now` dates the expiry.
 */
export function tileModel(item: WatchItem, q: Quote | undefined, now: number): TileModel {
  const { name, detail } = nameOf(item, now)
  const { change, dir } = dayChange(q)
  return {
    name,
    detail,
    price: fmtPrice(q?.ltp),
    change,
    dir,
    mark: rangeMark(q?.low, q?.high, q?.ltp),
  }
}
