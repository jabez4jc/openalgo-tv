// OpenAlgo TV: the phone's hooks (openalgo-mobile 77b8a83), with a throttle the TV's screens need
// (Milestone 3, task 3a; TV design 5.2: "at most 4 updates a second per tile and for the panel").
// The throttle lives in the hook, not in each subscription: the phone passes an inline subscribe to
// useSyncExternalStore, which React re-subscribes on every render, so a parent re-render would end
// a window early or drop its trailing render. Here the subscribe is memoised over
// [store, key, active, everyMs], and the window's last notify time and its trailing timer are refs.
// Milestone 3, task 4: the window runs on a monotonic clock (a wall clock set back never freezes a
// tile), and under a screen's ticker (QuoteTickerContext) the screen's tiles are told together, one
// commit per window, rather than each on its own trailing timer.
import { createContext, useCallback, useContext, useRef, useSyncExternalStore } from 'react'
import type { DepthBook, Quote } from './protocol'
import { monotonicNow, type QuoteTicker } from './ticker'
import type { TickStore } from './tickStore'

/** Provided by the app shell with `services.store`. */
export const TickStoreContext = createContext<TickStore | null>(null)

/**
 * A screen's ticker (the watchlist provides one): its throttled quotes are told of their ticks
 * together, at most once per the ticker's window, which then stands for each hook's `everyMs`.
 */
export const QuoteTickerContext = createContext<QuoteTicker | null>(null)

const useStore = (): TickStore => {
  const store = useContext(TickStoreContext)
  if (!store) throw new Error('TickStoreContext is not provided')
  return store
}

const noopUnsubscribe = () => {}

/**
 * One row re-renders only when its own key ticks, and only while `active`. An inactive hook
 * is not subscribed; when it turns active it resubscribes and re-reads, so it catches up.
 * With `everyMs` > 0 (the TV), no two of its re-renders are closer than `everyMs`, and a trailing
 * one shows the last value; under a screen's ticker, the ticker's window does this for the screen.
 */
export const useQuote = (key: string, active: boolean, everyMs = 0): Quote | undefined =>
  useQuoteFrom(useStore(), key, active, everyMs)

/** `useQuote` for a store the caller already holds (the live hooks get theirs from LiveContext). */
export const useQuoteFrom = (
  store: TickStore,
  key: string,
  active: boolean,
  everyMs = 0,
): Quote | undefined => {
  const ticker = useContext(QuoteTickerContext)
  /** When React was last told of a change, for this hook (the monotonic clock). */
  const lastAt = useRef(Number.NEGATIVE_INFINITY)
  /** The trailing notify, while one waits. */
  const trailing = useRef<ReturnType<typeof setTimeout> | null>(null)
  const subscribe = useCallback(
    (notify: () => void) => {
      if (!active) return noopUnsubscribe
      if (everyMs <= 0) return store.subscribe(key, notify)
      if (ticker !== null) {
        const off = store.subscribe(key, () => ticker.schedule(notify))
        return () => {
          off()
          ticker.cancel(notify)
        }
      }
      const unsubscribe = store.subscribe(key, () => {
        if (trailing.current !== null) return
        const wait = lastAt.current + everyMs - monotonicNow()
        if (wait <= 0) {
          lastAt.current = monotonicNow()
          notify()
          return
        }
        trailing.current = setTimeout(() => {
          trailing.current = null
          lastAt.current = monotonicNow()
          notify()
        }, wait)
      })
      return () => {
        unsubscribe()
        if (trailing.current !== null) clearTimeout(trailing.current)
        trailing.current = null
      }
    },
    [store, key, active, everyMs, ticker],
  )
  const read = useCallback(() => store.get(key), [store, key])
  return useSyncExternalStore(subscribe, read)
}

/** The depth book of a key, or undefined before the first depth tick. */
export const useDepth = (key: string, active: boolean): DepthBook | undefined =>
  useQuote(key, active)?.depth

/** True when the feed is not delivering (see the connection state). */
export const useFeedStale = (): boolean => {
  const store = useStore()
  return useSyncExternalStore(store.subscribeStale, store.isStale)
}
