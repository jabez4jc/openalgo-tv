// The watchlist's words (Milestone 3, task 4; TV design 5.2's lines and hints, word for word): the
// line under the tabs for each view of the web's lists, and the hint line for the tiles, the tabs
// and Try again. Words only: no glyphs (design 5.0).
import type { WatchlistsView } from '~/core/watchlists/contract'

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
