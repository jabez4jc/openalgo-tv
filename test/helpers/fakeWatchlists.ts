// The web's watchlists as a screen's test drives them by hand (the services build the real
// controller). The state changes when the test says; Try again is counted, never sent. No token, no
// network, no storage: a screen never sees either. Screen tests wrap the screen in
// `WatchlistsContext.Provider value={fake}` inside `ServicesProvider`.
import type { WatchlistsState, WatchlistsView, WebWatchlists } from '~/core/watchlists/contract'

export type FakeWatchlists = WebWatchlists & {
  /** Replaces the view (and the list shown, when given), as a read would, and tells subscribers. */
  set(view: WatchlistsView, shown?: string | null): void
  /** How often Try again was pressed. */
  retries: number
}

export function fakeWatchlists(
  view: WatchlistsView = { kind: 'loading' },
  shown: string | null = null,
): FakeWatchlists {
  let state: WatchlistsState = { view, shown }
  const listeners = new Set<() => void>()
  const tell = () => {
    for (const fn of Array.from(listeners)) fn()
  }
  const fake: FakeWatchlists = {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    set(next, nextShown) {
      state = { view: next, shown: nextShown === undefined ? state.shown : nextShown }
      tell()
    },
    setShown(listId) {
      state = { ...state, shown: listId }
      tell()
    },
    retries: 0,
    retry() {
      fake.retries++
    },
  }
  return fake
}
