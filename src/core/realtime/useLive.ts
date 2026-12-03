// Hooks for live prices: while the screen is active they hold a socket subscription and a polling
// consumer; the polling engine only calls REST for symbols the socket is not carrying.
//
// OpenAlgo TV: the phone's (openalgo-mobile 77b8a83) less useLiveDepth, with the TV's throttle
// (`everyMs`, LIVE_EVERY_MS) and `poll` for a screen that reads its quotes another way (Milestone
// 3, task 3a).
import { createContext, useContext, useEffect } from 'react'
import type { PollingEngine } from './polling'
import type { Quote } from './protocol'
import { quoteKey } from './protocol'
import type { TickStore } from './tickStore'
import { useQuoteFrom } from './useQuote'
import { useScreenActive } from './useScreenActive'
import type { Realtime } from './wsClient'

/** No two renders of a tile or the panel closer than this (TV design 5.2: 4 updates a second). */
export const LIVE_EVERY_MS = 250

export type LiveServices = {
  realtime: Pick<Realtime, 'acquire' | 'confirmedDepth'>
  polling: PollingEngine
  store: TickStore
}

/** Provided by the app shell. */
export const LiveContext = createContext<LiveServices | null>(null)

const useLive = (): LiveServices => {
  const live = useContext(LiveContext)
  if (!live) throw new Error('LiveContext is not provided')
  return live
}

/**
 * Live quote of a symbol; mode 1 is LTP only, 2 adds the day's range and volume. `everyMs` is the
 * least time between two re-renders (0: every flush); `poll` false holds no polling consumer.
 */
export const useLiveQuote = (
  exchange: string,
  symbol: string,
  mode: 1 | 2 = 2,
  everyMs = 0,
  poll = true,
): Quote | undefined => {
  const { realtime, polling, store } = useLive()
  const active = useScreenActive()
  const key = quoteKey(exchange, symbol)
  useEffect(() => {
    if (!active) return
    const release = realtime.acquire({ exchange, symbol, mode })
    const unregister = poll
      ? polling.register({ kind: 'quotes', keys: () => [key] }, true)
      : () => {}
    return () => {
      release()
      unregister()
    }
  }, [active, realtime, polling, exchange, symbol, mode, key, poll])
  return useQuoteFrom(store, key, active, everyMs)
}
