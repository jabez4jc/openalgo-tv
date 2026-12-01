// OpenAlgo TV: the phone's hooks (openalgo-mobile 77b8a83), with a throttle the TV's screens need
// (Milestone 3, task 3a; TV design 5.2: "at most 4 updates a second per tile and for the panel").
// The throttle lives in the hook, not in each subscription: the phone passes an inline subscribe to
// useSyncExternalStore, which React re-subscribes on every render, so a parent re-render would end
// a window early or drop its trailing render. Here the subscribe is memoised over
// [store, key, active, everyMs], and the window's last notify time and its trailing timer are refs.
import { createContext, useCallback, useContext, useRef, useSyncExternalStore } from 'react'
import type { DepthBook, Quote } from './protocol'
import type { TickStore } from './tickStore'

/** Provided by the app shell with `services.store`. */
export const TickStoreContext = createContext<TickStore | null>(null)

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
 * one shows the last value.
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
  /** When React was last told of a change, for this hook. */
  const lastAt = useRef(Number.NEGATIVE_INFINITY)
  /** The trailing notify, while one waits. */
  const trailing = useRef<ReturnType<typeof setTimeout> | null>(null)
  const subscribe = useCallback(
    (notify: () => void) => {
      if (!active) return noopUnsubscribe
      if (everyMs <= 0) return store.subscribe(key, notify)
      const unsubscribe = store.subscribe(key, () => {
        if (trailing.current !== null) return
        const wait = lastAt.current + everyMs - Date.now()
        if (wait <= 0) {
          lastAt.current = Date.now()
          notify()
          return
        }
        trailing.current = setTimeout(() => {
          trailing.current = null
          lastAt.current = Date.now()
          notify()
        }, wait)
      })
      return () => {
        unsubscribe()
        if (trailing.current !== null) clearTimeout(trailing.current)
        trailing.current = null
      }
    },
    [store, key, active, everyMs],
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
