// The web's watchlists on the TV (TV design 5.2 and 8; Milestone 3 plan, task 2). OpenAlgo 2.0.3.9
// sends a device the signed-in account's lists, read-only; the TV reads them on every app open and
// never edits them. The watchlist screen and the symbol search build against this file: types,
// constants and one React seam. No token, no network, nothing stored here.
import { createContext, useContext, useMemo, useSyncExternalStore } from 'react'

/** One symbol on a list, as the web keeps it. */
export type WatchItem = { exchange: string; symbol: string }

/** One of the web's lists, in its order; `id` is the web's, as a string. */
export type WebList = { id: string; name: string; items: WatchItem[] }

/**
 * Why the lists shown are not (or not freshly) the web's, for the line under the tabs (design 5.2):
 * `old_server`, a server without the device route (discovery names none, or the route is a 404);
 * `no_scope`, a sign-in without Charts (`read:charts`, or the route's 403); `unreachable`, no
 * answer and no copy (the default list shows); `stale`, no answer, so the copy fetched before shows.
 */
export type WatchlistsNote = 'old_server' | 'no_scope' | 'unreachable' | 'stale'

export type WatchlistsView =
  /** The first read of this app open is out and no copy is kept: at most OPEN_WAIT_MS. */
  | { kind: 'loading' }
  | { kind: 'lists'; source: 'web' | 'default'; lists: WebList[]; note: WatchlistsNote | null }

/** A snapshot: the same object until something changes (useSyncExternalStore). */
export type WatchlistsState = {
  view: WatchlistsView
  /** The list the trader last showed (its id), for the screens' tabs; null before any. */
  shown: string | null
}

/**
 * The web's watchlists while an app group runs (the services build the controller and provide it).
 * A screen reads it and picks the list shown; nothing here writes to the server.
 */
export type WebWatchlists = {
  getState(): WatchlistsState
  subscribe(fn: () => void): () => void
  setShown(listId: string): void
  /** Try again: one read now, unless a 429's Retry-After has not passed. */
  retry(): void
}

/** The list a server without web watchlists shows (design 5.2, section 13 decided). */
export const DEFAULT_LIST: WebList = {
  id: 'default',
  name: 'Default list',
  items: [
    { exchange: 'NSE_INDEX', symbol: 'NIFTY' },
    { exchange: 'NSE_INDEX', symbol: 'BANKNIFTY' },
    { exchange: 'BSE_INDEX', symbol: 'SENSEX' },
    { exchange: 'NSE', symbol: 'RELIANCE' },
    { exchange: 'NSE', symbol: 'HDFCBANK' },
    { exchange: 'NSE', symbol: 'INFY' },
    { exchange: 'NSE', symbol: 'TCS' },
    { exchange: 'NSE', symbol: 'ICICIBANK' },
    { exchange: 'NSE', symbol: 'SBIN' },
  ],
}

/** What an account with no list on the web shows: one tab, "This list is empty on OpenAlgo web". */
export const EMPTY_WEB_LIST: WebList = { id: 'none', name: 'Watchlist', items: [] }

/**
 * The copy's name in the profile's storage (`oa.<pid>.webWatchlists`): not `watchlists`, which
 * USER_CONTENT keeps through a "clear data", since this is the web's, fetched again on every open.
 */
export const WEB_WATCHLISTS_NAME = 'webWatchlists'

/** The server's limits (design 8), applied again to what the TV keeps. */
export const WATCHLIST_LIMITS = { lists: 50, items: 250 } as const
/** The longest reply taken, in characters; a longer one is refused and the transfer stopped. */
export const MAX_LISTS_CHARS = 1_000_000
/** The longest symbol or exchange kept, in characters. */
export const MAX_ITEM_CHARS = 64

export const WatchlistsContext = createContext<WebWatchlists | null>(null)

/** The web's watchlists, re-rendering when they change; ServicesProvider (or a test) provides them. */
export function useWatchlists(): WatchlistsState & {
  setShown(listId: string): void
  retry(): void
} {
  const w = useContext(WatchlistsContext)
  if (!w) throw new Error('WatchlistsContext is missing')
  const state = useSyncExternalStore(w.subscribe, w.getState)
  return useMemo(
    () => ({
      ...state,
      setShown: (listId: string) => w.setShown(listId),
      retry: () => w.retry(),
    }),
    [state, w],
  )
}
