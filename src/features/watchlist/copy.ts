// The watchlist's words (Milestone 3, task 4; TV design 5.2's lines and hints, word for word): the
// line under the tabs for each view of the web's lists, and the hint line for the tiles, the tabs
// and Try again. Words only: no glyphs (design 5.0).
// Milestone 3, task 6: the depth panel's sentences and labels.
import type { WatchlistsView } from '~/core/watchlists/contract'
import { istTime } from '~/ui/clock'

export const WATCHLIST_COPY = {
  fromWeb: 'from OpenAlgo web',
  oldServer: 'Update OpenAlgo to 2.0.3.9 to see your web watchlists',
  noScope: 'Sign this TV in again with Charts ticked to see your web watchlists',
  unreachable: 'Could not fetch your web watchlists: showing the default list',
  stale: 'Could not refresh your web watchlists: showing the last ones fetched',
  loading: 'Fetching your web watchlists…',
  empty: 'This list is empty on OpenAlgo web',
  retry: 'Try again',
} as const

/**
 * The depth panel's words (design 5.2): its one sentence for each line, the time of its last
 * update, and its labels. Buy and Sell name the day's totals over the bids and the asks: words,
 * never a control (charting only).
 */
export const DEPTH_COPY = {
  index: 'Indices have no market depth',
  noDepth: 'Your broker sends no depth for this symbol',
  closed: 'Market closed',
  readFailed: 'Market depth could not be read',
  /** No symbol to show while the shown list has some: the focus is on the tabs. */
  none: 'Move to a symbol to see its market depth',
  /** The shown list is empty: there is no symbol to move to (task 6b). */
  emptyList: 'Add symbols to this list on OpenAlgo web',
  updated: (ms: number) => `Updated ${istTime(ms)}`,
  buy: 'Buy',
  sell: 'Sell',
  /** The head over the levels (the owner's sketch, design 5.2): 'Qty  Bid | Ask  Qty'. */
  qty: 'Qty',
  bid: 'Bid',
  ask: 'Ask',
  open: 'Open',
  high: 'High',
  low: 'Low',
  prevClose: 'Prev close',
  volume: 'Volume',
  atp: 'ATP',
  circuit: 'Circuit',
  /** The circuit limits, lower to upper. */
  range: (low: string, high: string) => `${low} to ${high}`,
} as const

export const WATCHLIST_HINT = {
  /** A tile in the list's top row (the spec's hint). */
  topRow: 'OK: open chart · Up: lists · Back: return to chart',
  /** A tile in any other row. */
  tile: 'OK: open chart · Arrows: move · Back: return to chart',
  retry: 'OK: try again · Back: return to chart',
  /** The tabs' parts, joined by ` · ` (tabsHint). */
  symbols: 'OK or Down: symbols',
  lists: 'Left/Right: lists',
  tryAgain: 'Right: try again',
  back: 'Back: return to chart',
} as const

/** The line under the tabs for `view`; null for the default list with nothing to say. */
export function listLine(view: WatchlistsView): string | null {
  if (view.kind === 'loading') return WATCHLIST_COPY.loading
  switch (view.note) {
    case 'old_server':
      return WATCHLIST_COPY.oldServer
    case 'no_scope':
      return WATCHLIST_COPY.noScope
    case 'unreachable':
      return WATCHLIST_COPY.unreachable
    case 'stale':
      return WATCHLIST_COPY.stale
    default:
      return view.source === 'web' ? WATCHLIST_COPY.fromWeb : null
  }
}

/** Try again shows for the two could-not lines only (design 5.2). */
export function showsRetry(view: WatchlistsView): boolean {
  return view.kind === 'lists' && (view.note === 'unreachable' || view.note === 'stale')
}

/** The hint for a tile on `row` of the list: Up reaches the lists from the top row. */
export function tileHint(row: number): string {
  return row === 0 ? WATCHLIST_HINT.topRow : WATCHLIST_HINT.tile
}

/**
 * The hint on the tabs: OK or Down reach the symbols unless the list is empty; Left and Right
 * switch lists when there is more than one, else Right reaches Try again when it shows; then Back.
 */
export function tabsHint(o: { lists: number; empty: boolean; retry: boolean }): string {
  const parts: string[] = []
  if (!o.empty) parts.push(WATCHLIST_HINT.symbols)
  if (o.lists > 1) parts.push(WATCHLIST_HINT.lists)
  else if (o.retry) parts.push(WATCHLIST_HINT.tryAgain)
  parts.push(WATCHLIST_HINT.back)
  return parts.join(' · ')
}
